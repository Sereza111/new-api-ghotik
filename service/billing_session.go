package service

import (
	"errors"
	"fmt"
	"math"
	"net/http"
	"strings"
	"sync"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/logger"
	"github.com/QuantumNous/new-api/model"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/QuantumNous/new-api/relaykit/dto"
	"github.com/QuantumNous/new-api/relaykit/types"
	"github.com/QuantumNous/new-api/setting/operation_setting"

	"github.com/gin-gonic/gin"
)

// ---------------------------------------------------------------------------
// BillingSession — 统一计费会话
// ---------------------------------------------------------------------------

// BillingSession 封装单次请求的预扣费/结算/退款生命周期。
// 实现 relaycommon.BillingSettler 接口。
type BillingSession struct {
	commitErr          error // no replay when SQL may already have committed
	relayInfo          *relaycommon.RelayInfo
	funding            FundingSource
	preConsumedQuota   int  // 实际预扣额度（信任用户可能为 0）
	tokenConsumed      int  // 令牌额度实际扣减量
	extraReserved      int  // 发送前补充预扣的额度（订阅退款时需要单独回滚）
	trusted            bool // 是否命中信任额度旁路
	fullBalanceHeld    bool // ordinary finite raw-token request reserved the complete token balance
	fundingSettled     bool // funding.Settle 已成功，资金来源已提交
	settled            bool // Settle 全部完成（资金 + 令牌）
	refunded           bool // Refund 已调用
	refundStarted      bool // refund lifecycle started; reserve/settle must stay closed
	refundInFlight     bool // refund is being persisted
	tokenTargetGone    bool // ordinary raw-token key was deleted while this request was in flight
	lang               string
	mu                 sync.Mutex
	operationID        string
	pendingToken       *pendingTokenReservation
	settlementStarted  bool
	settlementTarget   int
	settlementReserved int
	pendingSettlement  *pendingTokenSettlement
}

type pendingTokenReservation struct {
	delta       int
	targetQuota int
	phase       string
	isExtension bool
}

type pendingTokenSettlement struct {
	from  int
	to    int
	delta int
	phase string
}

func settlementToken(info *relaycommon.RelayInfo) *model.SettlementToken {
	if info.IsPlayground || usesRawTokenQuota(info) {
		return nil
	}
	return &model.SettlementToken{ID: info.TokenId, UserID: info.UserId, Key: info.TokenKey, Unlimited: info.TokenUnlimited}
}

func tokenReserveError(err error) *types.NewAPIError {
	return types.NewErrorWithStatusCode(err, types.ErrorCodePreConsumeTokenQuotaFailed, http.StatusForbidden, types.ErrOptionWithSkipRetry(), types.ErrOptionWithNoRecordErrorLog())
}

func (s *BillingSession) tokenOperationID(phase string) string {
	if strings.TrimSpace(s.operationID) == "" {
		s.operationID = common.NewRequestId()
	}
	s.relayInfo.TokenQuotaOperationID = s.operationID
	return s.operationID + ":" + phase
}

// Settle 根据实际消耗额度进行结算。
// Raw-token allocations are adjusted before their monetary funding source.
// This ordering keeps a failed token mutation from committing a wallet charge;
// the durable operation marker makes a successful raw adjustment safe to retry.
func (s *BillingSession) Settle(actualQuota int) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	if s.settled {
		return nil
	}
	if s.commitErr != nil {
		return s.commitErr
	}
	if s.refundStarted || s.refunded || s.refundInFlight {
		return errors.New("billing refund has started")
	}
	if !usesRawTokenQuota(s.relayInfo) {
		if actualQuota < 0 {
			return errors.New("actual quota cannot be negative")
		}
		if s.settlementStarted && s.settlementTarget != actualQuota {
			return errors.New("cannot change the quota during a settlement retry")
		}
		s.settlementStarted, s.settlementTarget = true, actualQuota
		delta := actualQuota - s.preConsumedQuota
		if delta != 0 {
			if err := s.funding.Settle(delta); err != nil {
				if errors.Is(err, model.ErrSettlementCommitUnknown) {
					s.commitErr = err
				}
				return err
			}
			if s.funding.Source() == BillingSourceSubscription {
				s.relayInfo.SubscriptionPostDelta += int64(delta)
			}
		}
		s.tokenConsumed = actualQuota
		s.fundingSettled, s.settled = true, true
		return nil
	}
	isReseller := isResellerBilling(s.relayInfo)
	tracksRaw := tracksRawTokenQuota(s.relayInfo)
	tokenActualQuota := actualQuota
	if tracksRaw && tokenActualQuota < 0 {
		// A malformed provider usage value must never create a credit by
		// refunding more than the request reserved.
		common.SysLog(fmt.Sprintf("negative raw-token settlement quota clamped (userId=%d, tokenId=%d, quota=%d)",
			s.relayInfo.UserId, s.relayInfo.TokenId, tokenActualQuota))
		tokenActualQuota = 0
	}
	if isReseller && tracksRaw {
		if s.settlementStarted && tokenActualQuota != s.settlementTarget {
			return fmt.Errorf("billing settlement target changed from %d to %d", s.settlementTarget, tokenActualQuota)
		}
		if !s.settlementStarted {
			if err := s.reconcilePendingTokenReservationLocked(); err != nil {
				return err
			}
			s.settlementStarted = true
			s.settlementTarget = tokenActualQuota
			s.settlementReserved = s.tokenConsumed
		}
		phase := fmt.Sprintf("settle_from_%d_to_%d", s.settlementReserved, s.settlementTarget)
		charged := s.settlementTarget
		if !s.relayInfo.IsPlayground {
			var err error
			charged, err = model.SettleResellerTokenQuota(s.relayInfo.TokenId, s.relayInfo.TokenKey,
				s.settlementReserved, s.settlementTarget, s.tokenOperationID(phase))
			if err != nil {
				return err
			}
		}
		s.tokenConsumed = charged
		s.relayInfo.TokenQuotaCharged = &charged
		s.relayInfo.TokenQuotaUnfunded = s.settlementTarget - charged
		if s.relayInfo.TokenQuotaUnfunded > 0 {
			common.SysError(fmt.Sprintf("reseller usage exceeds available allocation; key disabled (requestId=%s, tokenId=%d, measured=%d, charged=%d, unfunded=%d)",
				s.relayInfo.RequestId, s.relayInfo.TokenId, s.settlementTarget, charged, s.relayInfo.TokenQuotaUnfunded))
		}
		s.fundingSettled = true // prepaid funding was purchased at key issuance
		s.settled = true
		s.syncRelayInfo()
		return nil
	}
	if usesRawTokenQuota(s.relayInfo) && !isReseller {
		if !tracksRaw {
			// Unlimited raw-token keys retain the ordinary monetary billing
			// semantics and never mutate the token-key counters.
			tokenActualQuota = 0
		} else if s.relayInfo.TokenQuotaActual == nil {
			// Missing raw usage must fail closed. Keeping the complete reservation
			// prevents a priced settlement value from being interpreted as tokens.
			tokenActualQuota = s.tokenConsumed
			common.SysLog(fmt.Sprintf("raw token quota settlement missing usage (userId=%d, tokenId=%d)",
				s.relayInfo.UserId, s.relayInfo.TokenId))
		} else {
			tokenActualQuota = *s.relayInfo.TokenQuotaActual
		}
	}
	if s.fullBalanceHeld && tokenActualQuota > s.tokenConsumed {
		// Legacy ordinary raw-token requests may still reserve the complete
		// allocation. Reseller requests reserve a proven per-request upper bound.
		tokenActualQuota = s.tokenConsumed
	}
	if tracksRaw {
		if s.settlementStarted && tokenActualQuota != s.settlementTarget {
			return fmt.Errorf("billing settlement target changed from %d to %d", s.settlementTarget, tokenActualQuota)
		}
		if !s.settlementStarted {
			s.settlementStarted = true
			s.settlementTarget = tokenActualQuota
		}
		if err := s.reconcilePendingTokenSettlementLocked(); err != nil {
			return err
		}
	}
	fundingDelta := actualQuota - s.preConsumedQuota
	tokenDelta := tokenActualQuota - s.tokenConsumed
	settlePhase := fmt.Sprintf("settle_from_%d_to_%d", s.tokenConsumed, tokenActualQuota)
	if fundingDelta == 0 && tokenDelta == 0 {
		s.settled = true
		return nil
	}

	// A finite raw-token reservation is a hard cap. Apply its idempotent
	// settlement before wallet/subscription funding so a token lookup or SQL
	// failure cannot leave a committed monetary charge with no way to refund the
	// allocation. Once the adjustment succeeds, retain the measured amount in
	// tokenConsumed; this is the amount that must be credited if funding fails
	// afterward.
	if tracksRaw && !s.relayInfo.IsPlayground && tokenDelta != 0 {
		s.pendingSettlement = &pendingTokenSettlement{
			from:  s.tokenConsumed,
			to:    tokenActualQuota,
			delta: -tokenDelta,
			phase: settlePhase,
		}
		var tokenErr error
		if !s.tokenTargetGone {
			if isReseller {
				tokenErr = model.ApplyResellerTokenQuotaAdjustment(
					s.relayInfo.TokenId,
					s.relayInfo.TokenKey,
					-tokenDelta,
					s.tokenOperationID(settlePhase),
				)
			} else {
				tokenErr = model.ApplyTokenQuotaAdjustmentOnce(
					s.relayInfo.TokenId,
					s.relayInfo.TokenKey,
					-tokenDelta,
					s.tokenOperationID(settlePhase),
				)
			}
		}
		if !isReseller && errors.Is(tokenErr, model.ErrTokenQuotaTargetNotFound) {
			// Deleting an ordinary key also discards its remaining raw allocation.
			// There is no token balance left to reconcile, but the independent
			// wallet/subscription charge must still be settled to actual usage.
			s.tokenTargetGone = true
			tokenErr = nil
			common.SysLog(fmt.Sprintf("raw token quota target disappeared during settlement (userId=%d, tokenId=%d); continuing funding settlement",
				s.relayInfo.UserId, s.relayInfo.TokenId))
		}
		if tokenErr != nil {
			if isDefinitiveTokenReservationFailure(tokenErr) {
				s.pendingSettlement = nil
			}
			common.SysLog(fmt.Sprintf("error adjusting raw token quota during settlement (userId=%d, tokenId=%d, delta=%d): %s",
				s.relayInfo.UserId, s.relayInfo.TokenId, tokenDelta, tokenErr.Error()))
			return tokenErr
		}
		s.pendingSettlement = nil
		s.tokenConsumed = tokenActualQuota
		s.fullBalanceHeld = false
		s.syncRelayInfo()
	}

	// The raw-token ledger has already been reconciled above. Only the
	// independently priced funding source remains.
	if !s.fundingSettled {
		if err := s.funding.Settle(fundingDelta); err != nil {
			if errors.Is(err, model.ErrSettlementCommitUnknown) {
				s.commitErr = err
			}
			return err
		}
		s.fundingSettled = true
	}
	// Subscription post-adjustment for the usage log.
	if s.funding.Source() == BillingSourceSubscription {
		s.relayInfo.SubscriptionPostDelta += int64(fundingDelta)
	}
	s.settled = true
	return nil
}

// Refund 退还所有预扣费，幂等安全。
//
// Refund the hold before the handler returns. A detached write can be
// lost while the HTTP server drains and closes the database.
func (s *BillingSession) Refund(c *gin.Context) {
	s.mu.Lock()
	if s.settled || s.refunded || s.refundInFlight || s.commitErr != nil {
		s.mu.Unlock()
		return
	}
	if isResellerBilling(s.relayInfo) && s.settlementStarted {
		// A delivered response must never become free after a failed/ambiguous
		// database acknowledgement. Retry its durable settlement instead.
		s.mu.Unlock()
		return
	}
	if s.pendingToken != nil {
		s.refundStarted = true
	}
	if err := s.reconcilePendingTokenReservationLocked(); err != nil {
		s.mu.Unlock()
		common.SysLog("error reconciling pending raw token reservation before refund: " + err.Error())
		return
	}
	if s.pendingSettlement != nil {
		s.refundStarted = true
	}
	if err := s.reconcilePendingTokenSettlementLocked(); err != nil {
		s.mu.Unlock()
		common.SysLog("error reconciling pending raw token settlement before refund: " + err.Error())
		return
	}
	if !s.needsRefundLocked() {
		s.mu.Unlock()
		return
	}
	s.refundStarted = true
	isReseller := isResellerBilling(s.relayInfo)
	isRawTokenQuota := usesRawTokenQuota(s.relayInfo)
	s.refundInFlight = true

	userID := s.relayInfo.UserId
	tokenConsumed := s.tokenConsumed
	fundingSource := s.funding.Source()
	logger.LogInfo(c, common.LogText("user %d request failed, refunding the pre-consumed quota (token_quota=%s, funding=%s)",
		userID, logger.FormatQuota(tokenConsumed), fundingSource))

	tokenId := s.relayInfo.TokenId
	tokenKey := s.relayInfo.TokenKey
	isPlayground := s.relayInfo.IsPlayground
	extraReserved := s.extraReserved
	subscriptionId := s.relayInfo.SubscriptionId
	funding := s.funding
	tokenTargetGone := s.tokenTargetGone
	refundOperationID := ""
	if isRawTokenQuota {
		refundOperationID = s.tokenOperationID(fmt.Sprintf("refund_target_0_from_%d", tokenConsumed))
	}
	s.mu.Unlock()

	if isRawTokenQuota {
		var refundErr error
		if tokenConsumed > 0 && !isPlayground && tracksRawTokenQuota(s.relayInfo) && !tokenTargetGone {
			if isReseller {
				refundErr = model.ApplyResellerTokenQuotaAdjustment(tokenId, tokenKey, tokenConsumed, refundOperationID)
			} else {
				refundErr = model.ApplyTokenQuotaAdjustmentOnce(tokenId, tokenKey, tokenConsumed, refundOperationID)
			}
		}
		if !isReseller && errors.Is(refundErr, model.ErrTokenQuotaTargetNotFound) {
			// The deleted key's raw allocation no longer exists. Treat that part of
			// the refund as complete so it cannot strand the independent funding
			// precharge. Other database errors remain retryable.
			s.mu.Lock()
			s.tokenTargetGone = true
			s.mu.Unlock()
			refundErr = nil
			common.SysLog(fmt.Sprintf("raw token quota target disappeared during refund (userId=%d, tokenId=%d); continuing funding refund",
				userID, tokenId))
		}
		if refundErr != nil {
			s.mu.Lock()
			s.refundInFlight = false
			s.mu.Unlock()
			common.SysLog("error refunding raw token quota: " + refundErr.Error())
			return
		}
		s.mu.Lock()
		s.tokenConsumed = 0
		s.mu.Unlock()

		if !isReseller {
			if refundErr = funding.Refund(); refundErr == nil && extraReserved > 0 &&
				funding.Source() == BillingSourceSubscription && subscriptionId > 0 {
				refundErr = model.PostConsumeUserSubscriptionDelta(subscriptionId, -int64(extraReserved))
				if refundErr == nil {
					s.mu.Lock()
					s.extraReserved = 0
					s.mu.Unlock()
				}
			}
			if refundErr != nil {
				s.mu.Lock()
				s.refundInFlight = false
				s.refunded = true
				s.mu.Unlock()
				common.SysLog("error refunding raw token funding source: " + refundErr.Error())
				return
			}
		}

		s.mu.Lock()
		s.refundInFlight = false
		s.refunded = true
		s.mu.Unlock()
		return
	}

	var refundErr error
	if sub, ok := funding.(*SubscriptionFunding); ok {
		refundErr = sub.refundWithExtensions(extraReserved)
	} else {
		refundErr = refundWithRetry(funding.Refund)
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	s.refundInFlight = false
	if refundErr != nil {
		if errors.Is(refundErr, model.ErrSettlementCommitUnknown) {
			s.commitErr = refundErr
		}
		common.SysError(fmt.Sprintf("billing refund failed (userId=%d, tokenId=%d): %v", userID, tokenId, refundErr))
		return
	}
	s.refunded = true
	s.tokenConsumed, s.extraReserved = 0, 0
}

// NeedsRefund 返回是否存在需要退还的预扣状态。
func (s *BillingSession) NeedsRefund() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.needsRefundLocked()
}

func (s *BillingSession) needsRefundLocked() bool {
	if s.commitErr != nil || (!usesRawTokenQuota(s.relayInfo) && s.settlementStarted) {
		return false
	}
	if isResellerBilling(s.relayInfo) && s.settlementStarted {
		return false
	}
	if s.settled || s.refunded || s.fundingSettled {
		// fundingSettled 时资金来源已提交结算，不能再退预扣费
		return false
	}
	if s.tokenConsumed > 0 {
		return true
	}
	if s.pendingToken != nil {
		return true
	}
	if wallet, ok := s.funding.(*WalletFunding); ok && wallet.reservation.Held() > 0 {
		return true
	}
	if s.extraReserved > 0 {
		return true
	}
	// 订阅可能在 tokenConsumed=0 时仍预扣了额度
	if sub, ok := s.funding.(*SubscriptionFunding); ok && sub.preConsumed > 0 {
		return true
	}
	return false
}

// GetPreConsumedQuota 返回实际预扣的额度。
func (s *BillingSession) GetPreConsumedQuota() int {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.preConsumedQuota
}

func (s *BillingSession) hasFullBalanceReservation() bool {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.fullBalanceHeld
}

func (s *BillingSession) Reserve(targetQuota int) error {
	return s.reserve(targetQuota, false)
}

// ReserveBeforeSubmit 在发起上游请求前补扣，钱包余额必须覆盖差额。
func (s *BillingSession) ReserveBeforeSubmit(targetQuota int) error {
	return s.reserve(targetQuota, true)
}

func (s *BillingSession) reserve(targetQuota int, requireAvailableQuota bool) error {
	s.mu.Lock()
	defer s.mu.Unlock()

	if s.refundStarted || s.refunded || s.refundInFlight {
		return errors.New("billing refund has started")
	}
	if s.settled || s.settlementStarted || s.commitErr != nil {
		return errors.New("billing session is already closed")
	}
	if err := s.reconcilePendingTokenReservationLocked(); err != nil {
		return err
	}
	if s.relayInfo != nil {
		_, imageRequest := s.relayInfo.Request.(*dto.ImageRequest)
		requireAvailableQuota = requireAvailableQuota || imageRequest || s.relayInfo.ImageRequestCount > 0
	}
	if s.trusted && !requireAvailableQuota || targetQuota <= s.preConsumedQuota {
		return nil
	}

	delta := targetQuota - s.preConsumedQuota
	if delta <= 0 {
		return nil
	}

	if err := s.reserveFunding(delta, requireAvailableQuota); err != nil {
		if errors.Is(err, model.ErrSettlementCommitUnknown) {
			s.commitErr = err
		}
		return err
	}
	tokenDelta := delta
	if usesRawTokenQuota(s.relayInfo) {
		if !isResellerBilling(s.relayInfo) {
			// Ordinary raw-token quota is reserved independently during initial
			// pre-consume. Tiered pricing may increase the monetary funding estimate
			// without changing that full-balance token reservation. Reseller requests
			// instead reserve a proven per-request bound, which can grow after channel
			// conversion adds input such as a configured system prompt.
			tokenDelta = 0
		}
	}
	if tokenDelta > 0 && tracksRawTokenQuota(s.relayInfo) {
		if err := s.reserveToken(tokenDelta, targetQuota, fmt.Sprintf("reserve_target_%d", targetQuota), true); err != nil {
			s.rollbackFundingReserve(delta)
			return err
		}
	}

	s.preConsumedQuota += delta
	s.tokenConsumed += tokenDelta
	s.extraReserved += delta
	if requireAvailableQuota {
		s.trusted = false
	}
	s.syncRelayInfo()
	return nil
}

// ---------------------------------------------------------------------------
// PreConsume — 统一预扣费入口（含信任额度旁路）
// ---------------------------------------------------------------------------

// preConsume 执行预扣费：信任检查 -> 令牌预扣 -> 资金来源预扣。
// 任一步骤失败时原子回滚已完成的步骤。
func (s *BillingSession) preConsume(c *gin.Context, quota int) *types.NewAPIError {
	effectiveFundingQuota := quota

	// ---- 信任额度旁路 ----
	if s.shouldTrust(c) {
		s.trusted = true
		effectiveFundingQuota = 0
		logger.LogInfo(c, common.LogText("user %d has enough quota, trusted without pre-consume (funding=%s)", s.relayInfo.UserId, s.funding.Source()))
	} else if effectiveFundingQuota > 0 {
		logger.LogInfo(c, common.LogText("user %d needs pre-consume %s (funding=%s)", s.relayInfo.UserId, logger.FormatQuota(effectiveFundingQuota), s.funding.Source()))
	}
	tokenQuota := effectiveFundingQuota
	if usesRawTokenQuota(s.relayInfo) {
		tokenQuota = s.relayInfo.TokenQuotaPreConsumed
		if tokenQuota == 0 && isResellerBilling(s.relayInfo) && tracksRawTokenQuota(s.relayInfo) &&
			!s.relayInfo.TokenQuotaReservationInitialized {
			tokenQuota = quota
		}
	}

	// ---- 1) 预扣令牌额度 ----
	if tokenQuota > 0 && tracksRawTokenQuota(s.relayInfo) {
		if err := s.reserveToken(tokenQuota, tokenQuota, "reserve_initial", false); err != nil {
			if apiErr, ok := err.(*types.NewAPIError); ok {
				return apiErr
			}
			return types.NewErrorWithStatusCode(err, types.ErrorCodePreConsumeTokenQuotaFailed, http.StatusForbidden, types.ErrOptionWithSkipRetry(), types.ErrOptionWithNoRecordErrorLog())
		}
		s.tokenConsumed = tokenQuota
	}

	// ---- 2) 预扣资金来源 ----
	if err := s.funding.PreConsume(effectiveFundingQuota); err != nil {
		if errors.Is(err, model.ErrTokenQuotaInsufficient) {
			return tokenReserveError(err)
		}
		// 预扣费失败，回滚令牌额度
		if s.tokenConsumed > 0 && !s.relayInfo.IsPlayground && tracksRawTokenQuota(s.relayInfo) {
			var rollbackErr error
			if isResellerBilling(s.relayInfo) {
				rollbackErr = model.ApplyResellerTokenQuotaAdjustment(
					s.relayInfo.TokenId, s.relayInfo.TokenKey, s.tokenConsumed,
					s.tokenOperationID("preconsume_rollback"),
				)
			} else {
				rollbackErr = model.ApplyTokenQuotaAdjustmentOnce(
					s.relayInfo.TokenId, s.relayInfo.TokenKey, s.tokenConsumed,
					s.tokenOperationID("preconsume_rollback"),
				)
			}
			if rollbackErr != nil {
				common.SysLog(common.LogText("error rolling back token quota (userId=%d, tokenId=%d, amount=%d, fundingErr=%s): %s",
					s.relayInfo.UserId, s.relayInfo.TokenId, s.tokenConsumed, err.Error(), rollbackErr.Error()))
			}
			s.tokenConsumed = 0
		}
		// TODO: model 层应定义哨兵错误（如 ErrNoActiveSubscription），用 errors.Is 替代字符串匹配
		if errors.Is(err, ErrInsufficientWalletQuota) {
			userQuota, quotaErr := model.GetUserQuota(s.relayInfo.UserId, false)
			if quotaErr != nil {
				userQuota = 0
			}
			return types.NewErrorWithStatusCode(
				errors.New(i18n.Translate(s.lang, i18n.MsgQuotaUserInsufficient, map[string]any{"Remaining": logger.FormatQuota(userQuota)})),
				types.ErrorCodeInsufficientUserQuota, http.StatusForbidden,
				types.ErrOptionWithSkipRetry(), types.ErrOptionWithNoRecordErrorLog())
		}
		errMsg := err.Error()
		if strings.Contains(errMsg, "no active subscription") || strings.Contains(errMsg, "subscription quota insufficient") {
			return types.NewErrorWithStatusCode(errors.New(i18n.Translate(s.lang, i18n.MsgQuotaSubscriptionInsufficient, map[string]any{"Error": errMsg})), types.ErrorCodeInsufficientUserQuota, http.StatusForbidden, types.ErrOptionWithSkipRetry(), types.ErrOptionWithNoRecordErrorLog())
		}
		return types.NewError(err, types.ErrorCodeUpdateDataError, types.ErrOptionWithSkipRetry())
	}

	if !usesRawTokenQuota(s.relayInfo) {
		s.tokenConsumed = effectiveFundingQuota
	}
	s.preConsumedQuota = effectiveFundingQuota

	// ---- 同步 RelayInfo 兼容字段 ----
	s.syncRelayInfo()

	return nil
}

func (s *BillingSession) reserveFunding(delta int, requireAvailableQuota bool) error {
	switch funding := s.funding.(type) {
	case *WalletFunding:
		if requireAvailableQuota {
			// Image quantities and task retry prices are known before
			// submission. Reserve atomically instead of admitting wallet debt.
			if err := funding.PreConsume(delta); err != nil {
				if errors.Is(err, model.ErrTokenQuotaInsufficient) {
					return tokenReserveError(err)
				}
				if errors.Is(err, ErrInsufficientWalletQuota) {
					return types.NewErrorWithStatusCode(err, types.ErrorCodeInsufficientUserQuota, http.StatusForbidden, types.ErrOptionWithSkipRetry(), types.ErrOptionWithNoRecordErrorLog())
				}
				return types.NewError(err, types.ErrorCodeUpdateDataError, types.ErrOptionWithSkipRetry())
			}
			return nil
		}
		// 与结算补扣（SettleBilling 正差额 → WalletFunding.Settle）语义一致：
		// 全额无条件扣减，余额不足的部分记为欠费（余额可为负），不中断请求，
		// 保证日志记录的预扣额度与用户余额的实际变动始终对账一致。
		// DecreaseUserQuota 仅在数据库错误时失败。
		if _, err := funding.reservation.Reserve(delta, false); err != nil {
			if errors.Is(err, model.ErrTokenQuotaInsufficient) {
				return tokenReserveError(err)
			}
			return types.NewError(err, types.ErrorCodeUpdateDataError, types.ErrOptionWithSkipRetry())
		}
		return nil
	case *SubscriptionFunding:
		if err := model.AdjustSubscriptionQuota(funding.subscriptionId, delta, funding.token, true); err != nil {
			if errors.Is(err, model.ErrTokenQuotaInsufficient) {
				return tokenReserveError(err)
			}
			return types.NewErrorWithStatusCode(
				errors.New(i18n.Translate(s.lang, i18n.MsgQuotaSubscriptionInsufficient, map[string]any{"Error": err.Error()})),
				types.ErrorCodeInsufficientUserQuota,
				http.StatusForbidden,
				types.ErrOptionWithSkipRetry(),
				types.ErrOptionWithNoRecordErrorLog(),
			)
		}
		return nil
	case *PrepaidTokenFunding:
		return nil
	default:
		return types.NewError(fmt.Errorf("unsupported funding source: %s", s.funding.Source()), types.ErrorCodeUpdateDataError, types.ErrOptionWithSkipRetry())
	}
}

func (s *BillingSession) rollbackFundingReserve(delta int) {
	switch funding := s.funding.(type) {
	case *WalletFunding:
		if err := funding.reservation.Release(delta); err != nil {
			common.SysLog(common.LogText("error rolling back wallet funding reserve: %s", err.Error()))
		}
	case *SubscriptionFunding:
		if err := model.PostConsumeUserSubscriptionDelta(funding.subscriptionId, -int64(delta)); err != nil {
			common.SysLog(common.LogText("error rolling back subscription funding reserve: %s", err.Error()))
		}
	case *PrepaidTokenFunding:
		return
	}
}

func (s *BillingSession) reserveToken(delta int, targetQuota int, phase string, isExtension bool) error {
	if delta <= 0 || s.relayInfo.IsPlayground {
		return nil
	}
	var err error
	if tracksRawTokenQuota(s.relayInfo) {
		s.pendingToken = &pendingTokenReservation{
			delta:       delta,
			targetQuota: targetQuota,
			phase:       phase,
			isExtension: isExtension,
		}
		if isResellerBilling(s.relayInfo) {
			err = model.ReserveResellerTokenQuota(
				s.relayInfo.TokenId,
				s.relayInfo.TokenKey,
				delta,
				s.tokenOperationID(phase),
			)
		} else {
			err = model.ApplyTokenQuotaAdjustmentOnce(
				s.relayInfo.TokenId,
				s.relayInfo.TokenKey,
				-delta,
				s.tokenOperationID(phase),
			)
		}
		if err == nil || isDefinitiveTokenReservationFailure(err) {
			s.pendingToken = nil
		}
	} else {
		err = PreConsumeTokenQuota(s.relayInfo, delta)
	}
	if err != nil {
		return types.NewErrorWithStatusCode(err, types.ErrorCodePreConsumeTokenQuotaFailed, http.StatusForbidden, types.ErrOptionWithSkipRetry(), types.ErrOptionWithNoRecordErrorLog())
	}
	return nil
}

// reconcilePendingTokenReservationLocked resolves an operation whose commit
// result was unknown. Callers hold s.mu so no settlement or refund can race the
// exact durable replay.
func (s *BillingSession) reconcilePendingTokenReservationLocked() error {
	pending := s.pendingToken
	if pending == nil {
		return nil
	}
	var err error
	if isResellerBilling(s.relayInfo) {
		err = model.ReserveResellerTokenQuota(
			s.relayInfo.TokenId,
			s.relayInfo.TokenKey,
			pending.delta,
			s.tokenOperationID(pending.phase),
		)
	} else {
		err = model.ApplyTokenQuotaAdjustmentOnce(
			s.relayInfo.TokenId,
			s.relayInfo.TokenKey,
			-pending.delta,
			s.tokenOperationID(pending.phase),
		)
	}
	if isDefinitiveTokenReservationFailure(err) {
		s.pendingToken = nil
		return nil
	}
	if err != nil {
		return err
	}
	s.pendingToken = nil
	if pending.targetQuota > s.tokenConsumed {
		s.tokenConsumed = pending.targetQuota
	}
	if isResellerBilling(s.relayInfo) && pending.targetQuota > s.preConsumedQuota {
		s.preConsumedQuota = pending.targetQuota
	}
	if pending.isExtension {
		s.extraReserved += pending.delta
	}
	s.syncRelayInfo()
	return nil
}

func (s *BillingSession) reconcilePendingTokenSettlementLocked() error {
	pending := s.pendingSettlement
	if pending == nil {
		return nil
	}
	var err error
	if isResellerBilling(s.relayInfo) {
		err = model.ApplyResellerTokenQuotaAdjustment(
			s.relayInfo.TokenId,
			s.relayInfo.TokenKey,
			pending.delta,
			s.tokenOperationID(pending.phase),
		)
	} else {
		err = model.ApplyTokenQuotaAdjustmentOnce(
			s.relayInfo.TokenId,
			s.relayInfo.TokenKey,
			pending.delta,
			s.tokenOperationID(pending.phase),
		)
	}
	if err != nil {
		if isDefinitiveTokenReservationFailure(err) {
			s.pendingSettlement = nil
		}
		return err
	}
	s.pendingSettlement = nil
	s.tokenConsumed = pending.to
	s.fullBalanceHeld = false
	s.syncRelayInfo()
	return nil
}

func isDefinitiveTokenReservationFailure(err error) bool {
	return errors.Is(err, model.ErrTokenQuotaInsufficient) ||
		errors.Is(err, model.ErrResellerTokenQuotaInsufficient) ||
		errors.Is(err, model.ErrTokenQuotaTargetNotFound)
}

func (s *BillingSession) refundPendingTokenReservation(c *gin.Context) {
	s.mu.Lock()
	hasPending := s.pendingToken != nil
	s.mu.Unlock()
	if !hasPending {
		return
	}
	for range 3 {
		if !s.NeedsRefund() {
			return
		}
		s.Refund(c)
	}
}

// shouldTrust 统一信任额度检查，适用于钱包和订阅。
func (s *BillingSession) shouldTrust(c *gin.Context) bool {
	// 异步任务（ForcePreConsume=true）必须预扣全额，不允许信任旁路
	if s.relayInfo.ForcePreConsume {
		return false
	}

	trustQuota := operation_setting.GetQuotaSetting().TrustQuotaUSD * common.QuotaPerUnit
	if trustQuota <= 0 || math.IsNaN(trustQuota) || math.IsInf(trustQuota, 0) {
		return false
	}

	// 检查令牌是否充足
	tokenTrusted := s.relayInfo.TokenUnlimited
	if !tokenTrusted {
		tokenQuota := c.GetInt("token_quota")
		tokenTrusted = float64(tokenQuota) > trustQuota
	}
	if !tokenTrusted {
		return false
	}

	switch s.funding.Source() {
	case BillingSourceWallet:
		return float64(s.relayInfo.UserQuota) > trustQuota
	case BillingSourceSubscription:
		// 订阅不能启用信任旁路。原因：
		// 1. PreConsumeUserSubscription 要求 amount>0 来创建预扣记录并锁定订阅
		// 2. SubscriptionFunding.PreConsume 忽略参数，始终用 s.amount 预扣
		// 3. 若信任旁路将 effectiveQuota 设为 0，会导致 preConsumedQuota 与实际订阅预扣不一致
		return false
	default:
		return false
	}
}

// syncRelayInfo 将 BillingSession 的状态同步到 RelayInfo 的兼容字段上。
func (s *BillingSession) syncRelayInfo() {
	info := s.relayInfo
	info.FinalPreConsumedQuota = s.preConsumedQuota
	info.TokenQuotaPreConsumed = s.tokenConsumed
	info.BillingSource = s.funding.Source()

	if sub, ok := s.funding.(*SubscriptionFunding); ok {
		info.SubscriptionId = sub.subscriptionId
		info.SubscriptionPreConsumed = sub.preConsumed + int64(s.extraReserved)
		info.SubscriptionPostDelta = 0
		info.SubscriptionAmountTotal = sub.AmountTotal
		info.SubscriptionAmountUsedAfterPreConsume = sub.AmountUsedAfter + int64(s.extraReserved)
		info.SubscriptionPlanId = sub.PlanId
		info.SubscriptionPlanTitle = sub.PlanTitle
	} else {
		info.SubscriptionId = 0
		info.SubscriptionPreConsumed = 0
	}
}

// ---------------------------------------------------------------------------
// NewBillingSession 工厂 — 根据计费偏好创建会话并处理回退
// ---------------------------------------------------------------------------

// NewBillingSession 根据用户计费偏好创建 BillingSession，处理 subscription_first / wallet_first 的回退。
func NewBillingSession(c *gin.Context, relayInfo *relaycommon.RelayInfo, preConsumedQuota int) (*BillingSession, *types.NewAPIError) {
	if relayInfo == nil {
		return nil, types.NewError(fmt.Errorf("relayInfo is nil"), types.ErrorCodeInvalidRequest, types.ErrOptionWithSkipRetry())
	}
	lang := ""
	if c != nil && c.Request != nil {
		lang = i18n.StatedLang(c)
	}

	if model.IsResellerTokenKey(relayInfo.TokenKey) {
		session := &BillingSession{
			relayInfo: relayInfo,
			funding:   &PrepaidTokenFunding{},
			lang:      lang,
		}
		if apiErr := session.preConsume(c, preConsumedQuota); apiErr != nil {
			session.refundPendingTokenReservation(c)
			return nil, apiErr
		}
		return session, nil
	}

	pref := common.NormalizeBillingPreference(relayInfo.UserSetting.BillingPreference)

	// 钱包路径需要先检查用户额度
	tryWallet := func() (*BillingSession, *types.NewAPIError) {
		userQuota, err := model.GetUserQuota(relayInfo.UserId, false)
		if err != nil {
			return nil, types.NewError(err, types.ErrorCodeQueryDataError, types.ErrOptionWithSkipRetry())
		}
		if preConsumedQuota > 0 && userQuota <= 0 {
			return nil, types.NewErrorWithStatusCode(
				errors.New(i18n.Translate(lang, i18n.MsgQuotaUserInsufficient, map[string]any{"Remaining": logger.FormatQuota(userQuota)})),
				types.ErrorCodeInsufficientUserQuota, http.StatusForbidden,
				types.ErrOptionWithSkipRetry(), types.ErrOptionWithNoRecordErrorLog())
		}
		if userQuota-preConsumedQuota < 0 {
			return nil, types.NewErrorWithStatusCode(
				errors.New(i18n.Translate(lang, i18n.MsgQuotaPreConsumeInsufficient, map[string]any{"Remaining": logger.FormatQuota(userQuota), "Required": logger.FormatQuota(preConsumedQuota)})),
				types.ErrorCodeInsufficientUserQuota, http.StatusForbidden,
				types.ErrOptionWithSkipRetry(), types.ErrOptionWithNoRecordErrorLog())
		}
		relayInfo.UserQuota = userQuota

		session := &BillingSession{
			relayInfo: relayInfo,
			funding:   &WalletFunding{userId: relayInfo.UserId, reservation: model.NewWalletReservationWithToken(relayInfo.UserId, settlementToken(relayInfo))},
			lang:      lang,
		}
		if apiErr := session.preConsume(c, preConsumedQuota); apiErr != nil {
			session.refundPendingTokenReservation(c)
			return nil, apiErr
		}
		return session, nil
	}

	trySubscription := func() (*BillingSession, *types.NewAPIError) {
		subConsume := int64(preConsumedQuota)
		if subConsume <= 0 {
			subConsume = 1
		}
		session := &BillingSession{
			relayInfo: relayInfo,
			lang:      lang,
			funding: &SubscriptionFunding{
				token:     settlementToken(relayInfo),
				requestId: relayInfo.RequestId,
				userId:    relayInfo.UserId,
				modelName: relayInfo.GetBillingModelName(),
				amount:    subConsume,
			},
		}
		// 必须传 subConsume 而非 preConsumedQuota，保证 SubscriptionFunding.amount、
		// preConsume 参数和 FinalPreConsumedQuota 三者一致，避免订阅多扣费。
		if apiErr := session.preConsume(c, int(subConsume)); apiErr != nil {
			session.refundPendingTokenReservation(c)
			return nil, apiErr
		}
		return session, nil
	}

	// A free model still needs a BillingSession to enforce raw token quota, but
	// it must not create a synthetic one-unit subscription charge.
	if usesRawTokenQuota(relayInfo) && !isResellerBilling(relayInfo) && preConsumedQuota == 0 {
		return tryWallet()
	}

	switch pref {
	case "subscription_only":
		return trySubscription()
	case "wallet_only":
		return tryWallet()
	case "wallet_first":
		session, err := tryWallet()
		if err != nil {
			if err.GetErrorCode() == types.ErrorCodeInsufficientUserQuota {
				return trySubscription()
			}
			return nil, err
		}
		return session, nil
	case "subscription_first":
		fallthrough
	default:
		hasSub, subCheckErr := model.HasActiveUserSubscription(relayInfo.UserId)
		if subCheckErr != nil {
			return nil, types.NewError(subCheckErr, types.ErrorCodeQueryDataError, types.ErrOptionWithSkipRetry())
		}
		if !hasSub {
			return tryWallet()
		}
		session, apiErr := trySubscription()
		if apiErr != nil {
			if apiErr.GetErrorCode() == types.ErrorCodeInsufficientUserQuota {
				// 仅当用户的活跃订阅允许钱包回退时才回退到钱包，否则返回订阅额度不足错误
				allowOverflow, overflowErr := model.UserActiveSubscriptionsAllowWalletOverflow(relayInfo.UserId)
				if overflowErr != nil {
					return nil, types.NewError(overflowErr, types.ErrorCodeQueryDataError, types.ErrOptionWithSkipRetry())
				}
				if allowOverflow {
					return tryWallet()
				}
				return nil, apiErr
			}
			return nil, apiErr
		}
		return session, nil
	}
}
