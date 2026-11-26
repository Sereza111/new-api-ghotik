package model

import (
	"crypto/sha256"
	"encoding/binary"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/logger"
	"github.com/QuantumNous/new-api/setting"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/shopspring/decimal"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

const (
	ReferralRewardTypeTelegramSubscription = "telegram_subscription"
	ReferralRewardTypeTelegramPromotion    = "telegram_referral_promotion"
	ReferralRewardTypeTopUpCommission      = "topup_commission"

	ReferralRewardStatusPending   = "pending"
	ReferralRewardStatusAvailable = "available"
	ReferralRewardStatusRevoked   = "revoked"

	telegramReferralQualificationWindow = 30 * 24 * time.Hour
)

// ReferralReward is the durable source ledger for referral earnings. The
// reward type and source id pair makes webhook retries and repeated Telegram
// updates idempotent across every supported database.
type ReferralReward struct {
	Id               int    `json:"id" gorm:"primaryKey"`
	InviterId        int    `json:"inviter_id" gorm:"not null;index"`
	InviteeId        int    `json:"invitee_id" gorm:"not null;index"`
	RewardType       string `json:"reward_type" gorm:"type:varchar(32);not null;uniqueIndex:idx_referral_reward_source,priority:1"`
	SourceId         int    `json:"source_id" gorm:"not null;uniqueIndex:idx_referral_reward_source,priority:2"`
	BasisQuota       int    `json:"basis_quota" gorm:"type:bigint;not null"`
	RateBps          int    `json:"rate_bps" gorm:"not null"`
	RewardQuota      int    `json:"reward_quota" gorm:"type:bigint;not null"`
	Status           string `json:"status" gorm:"type:varchar(16);not null;index"`
	AvailableAt      int64  `json:"available_at" gorm:"type:bigint;not null;index"`
	CreatedAt        int64  `json:"created_at" gorm:"type:bigint;not null"`
	SettledAt        int64  `json:"settled_at" gorm:"type:bigint;not null;default:0"`
	RevokedAt        int64  `json:"revoked_at" gorm:"type:bigint;not null;default:0"`
	RevocationReason string `json:"revocation_reason" gorm:"type:varchar(64)"`
}

func (ReferralReward) TableName() string {
	return "referral_rewards"
}

type ReferralLevel struct {
	Code                    string  `json:"code"`
	Name                    string  `json:"name"`
	CurrentThreshold        int     `json:"current_threshold"`
	NextThreshold           *int    `json:"next_threshold"`
	ProgressPercent         float64 `json:"progress_percent"`
	TopUpFeeDiscountPercent float64 `json:"topup_fee_discount_percent"`
}

type referralLevelDefinition struct {
	code      string
	name      string
	threshold int
	discount  float64
}

var referralLevelDefinitions = []referralLevelDefinition{
	{code: "starter", name: "Starter", threshold: 0, discount: 0},
	{code: "bronze", name: "Bronze", threshold: 5, discount: 1},
	{code: "silver", name: "Silver", threshold: 20, discount: 2},
	{code: "gold", name: "Gold", threshold: 50, discount: 3},
}

func ResolveReferralLevel(qualifiedCount int) ReferralLevel {
	if qualifiedCount < 0 {
		qualifiedCount = 0
	}
	currentIndex := 0
	for index, definition := range referralLevelDefinitions {
		if qualifiedCount < definition.threshold {
			break
		}
		currentIndex = index
	}

	current := referralLevelDefinitions[currentIndex]
	level := ReferralLevel{
		Code:                    current.code,
		Name:                    current.name,
		CurrentThreshold:        current.threshold,
		ProgressPercent:         100,
		TopUpFeeDiscountPercent: current.discount,
	}
	if currentIndex == len(referralLevelDefinitions)-1 {
		return level
	}

	next := referralLevelDefinitions[currentIndex+1].threshold
	level.NextThreshold = &next
	level.ProgressPercent = float64(qualifiedCount-current.threshold) * 100 / float64(next-current.threshold)
	if level.ProgressPercent < 0 {
		level.ProgressPercent = 0
	}
	if level.ProgressPercent > 100 {
		level.ProgressPercent = 100
	}
	return level
}

func qualifiedReferralCount(query *gorm.DB, inviterId int) (int, error) {
	var count int64
	err := query.Model(&ReferralReward{}).
		Where("inviter_id = ? AND reward_type IN ? AND status = ?", inviterId, telegramReferralRewardTypes(), ReferralRewardStatusAvailable).
		Count(&count).Error
	return int(count), err
}

func telegramReferralRewardTypes() []string {
	return []string{ReferralRewardTypeTelegramSubscription, ReferralRewardTypeTelegramPromotion}
}

func GetUserReferralLevel(userId int) (ReferralLevel, error) {
	if err := settleMatureReferralRewards(userId, time.Now().Unix()); err != nil {
		return ReferralLevel{}, err
	}
	count, err := qualifiedReferralCount(DB, userId)
	if err != nil {
		return ReferralLevel{}, err
	}
	return ResolveReferralLevel(count), nil
}

func createTelegramReferralRewardWithTx(tx *gorm.DB, user *User, bonus *TelegramChannelBonus) error {
	return createTelegramRewardWithTx(tx, user, bonus, ReferralRewardTypeTelegramSubscription, false)
}

func createTelegramPromotionRewardWithTx(tx *gorm.DB, user *User, bonus *TelegramChannelBonus) error {
	return createTelegramRewardWithTx(tx, user, bonus, ReferralRewardTypeTelegramPromotion, true)
}

func createTelegramRewardWithTx(tx *gorm.DB, user *User, bonus *TelegramChannelBonus, rewardType string, referralRequired bool) error {
	if user.InviterId <= 0 || user.InviterId == user.Id {
		if referralRequired {
			return ErrTelegramChannelBonusReferralRequired
		}
		return nil
	}

	var inviter User
	if err := tx.Select("id", "status").Where("id = ?", user.InviterId).First(&inviter).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			if referralRequired {
				return ErrTelegramChannelBonusReferralRequired
			}
			return nil
		}
		return err
	}
	if inviter.Status != common.UserStatusEnabled {
		if referralRequired {
			return ErrTelegramChannelBonusReferralRequired
		}
		return nil
	}

	rewardQuota := common.QuotaForInviter
	if !operation_setting.IsPaymentComplianceConfirmed() {
		rewardQuota = 0
	}
	if rewardQuota < 0 || rewardQuota > common.MaxWalletQuota {
		return errors.New("invalid Telegram referral reward quota")
	}

	createdAt := bonus.CreatedAt
	return tx.Clauses(clause.OnConflict{
		Columns:   []clause.Column{{Name: "reward_type"}, {Name: "source_id"}},
		DoNothing: true,
	}).Create(&ReferralReward{
		InviterId:   user.InviterId,
		InviteeId:   user.Id,
		RewardType:  rewardType,
		SourceId:    bonus.Id,
		RewardQuota: rewardQuota,
		Status:      ReferralRewardStatusPending,
		AvailableAt: time.Unix(createdAt, 0).Add(telegramReferralQualificationWindow).Unix(),
		CreatedAt:   createdAt,
	}).Error
}

func revokeTelegramReferralRewardWithTx(tx *gorm.DB, bonusId int, now int64, reason string) error {
	return tx.Model(&ReferralReward{}).
		Where("reward_type IN ? AND source_id = ? AND status = ?", telegramReferralRewardTypes(), bonusId, ReferralRewardStatusPending).
		Updates(map[string]any{
			"status":            ReferralRewardStatusRevoked,
			"revoked_at":        now,
			"revocation_reason": strings.TrimSpace(reason),
		}).Error
}

// reconcileTelegramReferralRewardWithTx repairs the durable ledger for
// callbacks that were previously acknowledged while ledger writes were
// best-effort. The source unique index keeps repeated callbacks idempotent.
func reconcileTelegramReferralRewardWithTx(tx *gorm.DB, user *User, bonus *TelegramChannelBonus) error {
	if err := createTelegramReferralRewardWithTx(tx, user, bonus); err != nil {
		return err
	}
	if bonus.RevokedAt == 0 {
		return nil
	}
	reason := strings.TrimSpace(bonus.RevocationReason)
	if reason == "" {
		reason = "left_channel"
	}
	return revokeTelegramReferralRewardWithTx(tx, bonus.Id, bonus.RevokedAt, reason)
}

type TelegramPromotionCandidate struct {
	BonusId     int    `json:"bonus_id"`
	TelegramId  string `json:"telegram_id"`
	Channel     string `json:"channel"`
	AvailableAt int64  `json:"available_at"`
}

type TelegramPromotionSettlement struct {
	InviteeId    int
	InviterId    int
	InviteeQuota int
	InviterQuota int
}

func HasDueTelegramPromotions(now int64) bool {
	if now <= 0 {
		return false
	}
	var count int64
	if err := DB.Model(&ReferralReward{}).
		Where("reward_type = ? AND status = ? AND available_at <= ?", ReferralRewardTypeTelegramPromotion, ReferralRewardStatusPending, now).
		Count(&count).Error; err != nil {
		common.SysError(common.LogText("failed to count due Telegram referral promotions: %v", err))
		return false
	}
	return count > 0
}

func ListDueTelegramPromotions(now int64, limit int) ([]TelegramPromotionCandidate, error) {
	if now <= 0 {
		return nil, errors.New("invalid Telegram promotion maturity time")
	}
	if limit <= 0 || limit > 500 {
		limit = 100
	}
	candidates := make([]TelegramPromotionCandidate, 0)
	err := DB.Model(&ReferralReward{}).
		Select("telegram_channel_bonuses.id AS bonus_id, telegram_channel_bonuses.telegram_id, telegram_channel_bonuses.channel, referral_rewards.available_at").
		Joins("JOIN telegram_channel_bonuses ON telegram_channel_bonuses.id = referral_rewards.source_id").
		Where("referral_rewards.reward_type = ? AND referral_rewards.status = ? AND referral_rewards.available_at <= ? AND telegram_channel_bonuses.revoked_at = ?", ReferralRewardTypeTelegramPromotion, ReferralRewardStatusPending, now, 0).
		Order("referral_rewards.id ASC").
		Limit(limit).
		Scan(&candidates).Error
	return candidates, err
}

func RevokeDueTelegramPromotion(bonusId int, now int64, reason string) (bool, error) {
	if bonusId <= 0 || now <= 0 || strings.TrimSpace(reason) == "" {
		return false, errors.New("invalid Telegram promotion revocation")
	}
	changed := false
	err := DB.Transaction(func(tx *gorm.DB) error {
		var bonus TelegramChannelBonus
		if err := lockForUpdate(tx).First(&bonus, bonusId).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return nil
			}
			return err
		}
		var reward ReferralReward
		if err := lockForUpdate(tx).
			Where("reward_type = ? AND source_id = ? AND status = ?", ReferralRewardTypeTelegramPromotion, bonus.Id, ReferralRewardStatusPending).
			First(&reward).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return nil
			}
			return err
		}
		if reward.AvailableAt > now {
			return nil
		}
		if err := revokeTelegramPromotionWithTx(tx, &bonus, &reward, now, reason); err != nil {
			return err
		}
		changed = true
		return nil
	})
	return changed, err
}

func SettleDueTelegramPromotion(bonusId int, now int64) (*TelegramPromotionSettlement, bool, error) {
	if bonusId <= 0 || now <= 0 {
		return nil, false, errors.New("invalid Telegram promotion settlement")
	}
	settlement := &TelegramPromotionSettlement{}
	changed := false
	err := DB.Transaction(func(tx *gorm.DB) error {
		var bonus TelegramChannelBonus
		if err := lockForUpdate(tx).First(&bonus, bonusId).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return nil
			}
			return err
		}
		var reward ReferralReward
		if err := lockForUpdate(tx).
			Where("reward_type = ? AND source_id = ? AND status = ?", ReferralRewardTypeTelegramPromotion, bonus.Id, ReferralRewardStatusPending).
			First(&reward).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return nil
			}
			return err
		}
		if reward.AvailableAt > now {
			return nil
		}
		if bonus.RevokedAt != 0 {
			reason := strings.TrimSpace(bonus.RevocationReason)
			if reason == "" {
				reason = "left_channel"
			}
			revokedAt := bonus.RevokedAt
			if revokedAt <= 0 {
				revokedAt = now
			}
			return revokeTelegramPromotionWithTx(tx, &bonus, &reward, revokedAt, reason)
		}
		if bonus.QuotaAwarded <= 0 || bonus.QuotaAwarded > common.MaxWalletQuota || reward.RewardQuota < 0 || reward.RewardQuota > common.MaxWalletQuota {
			return revokeTelegramPromotionWithTx(tx, &bonus, &reward, now, "invalid_reward_quota")
		}

		userIds := []int{reward.InviterId, reward.InviteeId}
		if userIds[0] > userIds[1] {
			userIds[0], userIds[1] = userIds[1], userIds[0]
		}
		var users []User
		if err := lockForUpdate(tx).Where("id IN ?", userIds).Order("id ASC").Find(&users).Error; err != nil {
			return err
		}
		usersById := make(map[int]*User, len(users))
		for index := range users {
			usersById[users[index].Id] = &users[index]
		}
		inviter := usersById[reward.InviterId]
		invitee := usersById[reward.InviteeId]
		if inviter == nil || invitee == nil || inviter.Status != common.UserStatusEnabled || invitee.Status != common.UserStatusEnabled {
			return revokeTelegramPromotionWithTx(tx, &bonus, &reward, now, "account_unavailable")
		}
		if invitee.Quota > common.MaxWalletQuota-bonus.QuotaAwarded || inviter.AffQuota > common.MaxWalletQuota-reward.RewardQuota || inviter.AffHistoryQuota > common.MaxWalletQuota-reward.RewardQuota {
			return revokeTelegramPromotionWithTx(tx, &bonus, &reward, now, "wallet_limit")
		}

		inviteeResult := tx.Model(&User{}).Where("id = ? AND status = ?", invitee.Id, common.UserStatusEnabled).
			Update("quota", invitee.Quota+bonus.QuotaAwarded)
		if inviteeResult.Error != nil {
			return inviteeResult.Error
		}
		if inviteeResult.RowsAffected != 1 {
			return gorm.ErrRecordNotFound
		}
		if reward.RewardQuota > 0 {
			inviterResult := tx.Model(&User{}).Where("id = ? AND status = ?", inviter.Id, common.UserStatusEnabled).
				Updates(map[string]any{
					"aff_quota":   inviter.AffQuota + reward.RewardQuota,
					"aff_history": inviter.AffHistoryQuota + reward.RewardQuota,
				})
			if inviterResult.Error != nil {
				return inviterResult.Error
			}
			if inviterResult.RowsAffected != 1 {
				return gorm.ErrRecordNotFound
			}
		}
		rewardResult := tx.Model(&ReferralReward{}).
			Where("id = ? AND status = ?", reward.Id, ReferralRewardStatusPending).
			Updates(map[string]any{
				"status":     ReferralRewardStatusAvailable,
				"settled_at": now,
			})
		if rewardResult.Error != nil {
			return rewardResult.Error
		}
		if rewardResult.RowsAffected != 1 {
			return gorm.ErrRecordNotFound
		}

		settlement.InviteeId = invitee.Id
		settlement.InviterId = inviter.Id
		settlement.InviteeQuota = bonus.QuotaAwarded
		settlement.InviterQuota = reward.RewardQuota
		changed = true
		return nil
	})
	if err != nil || !changed {
		return settlement, changed, err
	}
	syncCreditUserQuotaCache(settlement.InviteeId, settlement.InviteeQuota, "Telegram referral promotion")
	RecordLog(settlement.InviteeId, LogTypeSystem, common.NewMessage(
		"Invitation code bonus {{quota}}",
		map[string]any{"quota": logger.FormatQuota(settlement.InviteeQuota)},
	))
	return settlement, true, nil
}

func revokeTelegramPromotionWithTx(tx *gorm.DB, bonus *TelegramChannelBonus, reward *ReferralReward, now int64, reason string) error {
	reason = strings.TrimSpace(reason)
	if reason == "" {
		return errors.New("Telegram promotion revocation reason is required")
	}
	bonusResult := tx.Model(&TelegramChannelBonus{}).
		Where("id = ? AND revoked_at = ?", bonus.Id, 0).
		Updates(map[string]any{
			"revoked_at":        now,
			"revocation_reason": reason,
		})
	if bonusResult.Error != nil {
		return bonusResult.Error
	}
	if bonusResult.RowsAffected == 1 {
		bonus.RevokedAt = now
		bonus.RevocationReason = reason
	}
	rewardResult := tx.Model(&ReferralReward{}).
		Where("id = ? AND status = ?", reward.Id, ReferralRewardStatusPending).
		Updates(map[string]any{
			"status":            ReferralRewardStatusRevoked,
			"revoked_at":        now,
			"revocation_reason": reason,
		})
	if rewardResult.Error != nil {
		return rewardResult.Error
	}
	if rewardResult.RowsAffected == 1 {
		reward.Status = ReferralRewardStatusRevoked
		reward.RevokedAt = now
		reward.RevocationReason = reason
	}
	return nil
}

// CreateTopUpReferralRewardWithTx records and credits the inviter's commission
// inside the same transaction as the successful balance top-up. Callers must
// pass a locked top-up source and invoke this helper at most once per source.
func CreateTopUpReferralRewardWithTx(tx *gorm.DB, topUpId int, inviteeId int, basisQuota int) error {
	if topUpId <= 0 || inviteeId <= 0 || basisQuota <= 0 || setting.ReferralTopUpRewardPercent <= 0 || !operation_setting.IsPaymentComplianceConfirmed() {
		return nil
	}

	var invitee User
	if err := tx.Select("id", "inviter_id").First(&invitee, inviteeId).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil
		}
		return err
	}
	if invitee.InviterId <= 0 || invitee.InviterId == invitee.Id {
		return nil
	}

	rateBps64 := decimal.NewFromFloat(setting.ReferralTopUpRewardPercent).Mul(decimal.NewFromInt(100)).Round(0).IntPart()
	if rateBps64 <= 0 || rateBps64 > 10000 {
		common.SysError("invalid referral top-up reward percent; referral reward skipped")
		return nil
	}
	rateBps := int(rateBps64)
	rewardQuota, err := common.WalletQuotaFromDecimalStrict(
		decimal.NewFromInt(int64(basisQuota)).Mul(decimal.NewFromInt(int64(rateBps))).Div(decimal.NewFromInt(10000)),
	)
	if err != nil {
		common.SysError(common.LogText("referral reward quota is invalid; reward skipped: %v", err))
		return nil
	}
	if rewardQuota <= 0 {
		return nil
	}

	var inviter User
	if err := lockForUpdate(tx).Select("id", "status", "aff_quota", "aff_history").First(&inviter, invitee.InviterId).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil
		}
		return err
	}
	if inviter.Status != common.UserStatusEnabled {
		return nil
	}
	if inviter.AffQuota > common.MaxWalletQuota-rewardQuota || inviter.AffHistoryQuota > common.MaxWalletQuota-rewardQuota {
		common.SysError(common.LogText("referral reward balance limit reached for inviter %d; reward skipped", inviter.Id))
		return nil
	}

	now := time.Now().Unix()
	reward := ReferralReward{
		InviterId:   invitee.InviterId,
		InviteeId:   invitee.Id,
		RewardType:  ReferralRewardTypeTopUpCommission,
		SourceId:    topUpId,
		BasisQuota:  basisQuota,
		RateBps:     rateBps,
		RewardQuota: rewardQuota,
		Status:      ReferralRewardStatusAvailable,
		AvailableAt: now,
		CreatedAt:   now,
		SettledAt:   now,
	}
	result := tx.Clauses(clause.OnConflict{
		Columns:   []clause.Column{{Name: "reward_type"}, {Name: "source_id"}},
		DoNothing: true,
	}).Create(&reward)
	if result.Error != nil {
		return result.Error
	}
	if result.RowsAffected == 0 {
		return nil
	}

	result = tx.Model(&User{}).
		Where("id = ?", inviter.Id).
		Updates(map[string]any{
			"aff_quota":   inviter.AffQuota + rewardQuota,
			"aff_history": inviter.AffHistoryQuota + rewardQuota,
		})
	if result.Error != nil {
		return result.Error
	}
	if result.RowsAffected != 1 {
		return gorm.ErrRecordNotFound
	}
	return nil
}

func settleMatureReferralRewards(inviterId int, now int64) error {
	return DB.Transaction(func(tx *gorm.DB) error {
		var pendingCount int64
		if err := tx.Model(&ReferralReward{}).
			Where("inviter_id = ? AND reward_type = ? AND status = ? AND available_at <= ?", inviterId, ReferralRewardTypeTelegramSubscription, ReferralRewardStatusPending, now).
			Count(&pendingCount).Error; err != nil {
			return err
		}
		if pendingCount == 0 {
			return nil
		}

		// Keep the same lock order as top-up settlement: inviter first, then
		// reward rows. This prevents a reward/top-up deadlock on MySQL and
		// PostgreSQL when both paths run for the same inviter.
		var inviter User
		if err := lockForUpdate(tx).First(&inviter, inviterId).Error; err != nil {
			return err
		}
		var rewards []ReferralReward
		if err := lockForUpdate(tx).
			Where("inviter_id = ? AND reward_type = ? AND status = ? AND available_at <= ?", inviterId, ReferralRewardTypeTelegramSubscription, ReferralRewardStatusPending, now).
			Order("id asc").
			Find(&rewards).Error; err != nil {
			return err
		}
		if len(rewards) == 0 {
			return nil
		}
		for _, reward := range rewards {
			if reward.RewardQuota < 0 || inviter.AffQuota > common.MaxWalletQuota-reward.RewardQuota || inviter.AffHistoryQuota > common.MaxWalletQuota-reward.RewardQuota {
				if err := tx.Model(&ReferralReward{}).
					Where("id = ? AND status = ?", reward.Id, ReferralRewardStatusPending).
					Updates(map[string]any{
						"status":            ReferralRewardStatusRevoked,
						"revoked_at":        now,
						"revocation_reason": "wallet_limit",
					}).Error; err != nil {
					return err
				}
				continue
			}
			result := tx.Model(&ReferralReward{}).
				Where("id = ? AND status = ?", reward.Id, ReferralRewardStatusPending).
				Updates(map[string]any{"status": ReferralRewardStatusAvailable, "settled_at": now})
			if result.Error != nil {
				return result.Error
			}
			if result.RowsAffected != 1 {
				continue
			}
			if reward.RewardQuota == 0 {
				continue
			}
			inviter.AffQuota += reward.RewardQuota
			inviter.AffHistoryQuota += reward.RewardQuota
		}
		return tx.Model(&User{}).Where("id = ?", inviter.Id).Updates(map[string]any{
			"aff_quota":   inviter.AffQuota,
			"aff_history": inviter.AffHistoryQuota,
		}).Error
	})
}

type ReferralOverview struct {
	ReferralCode         string        `json:"referral_code"`
	MembershipCardNumber string        `json:"membership_card_number"`
	RegisteredCount      int           `json:"registered_count"`
	QualifiedCount       int           `json:"qualified_count"`
	AvailableQuota       int           `json:"available_quota"`
	PendingQuota         int           `json:"pending_quota"`
	LifetimeQuota        int           `json:"lifetime_quota"`
	ChannelRewardQuota   int           `json:"channel_reward_quota"`
	InviteeRewardQuota   int           `json:"invitee_reward_quota"`
	QualificationDays    int           `json:"qualification_days"`
	TopUpRewardPercent   float64       `json:"topup_reward_percent"`
	Level                ReferralLevel `json:"level"`
}

func referralMembershipCardNumber(userId int, referralCode string) string {
	digest := sha256.Sum256([]byte(fmt.Sprintf("referral-membership:%d:%s", userId, strings.TrimSpace(referralCode))))
	number := binary.BigEndian.Uint64(digest[:8]) % 10_000_000_000_000_000
	return fmt.Sprintf("%016d", number)
}

func GetReferralOverview(userId int) (*ReferralOverview, error) {
	if err := settleMatureReferralRewards(userId, time.Now().Unix()); err != nil {
		return nil, err
	}

	var user User
	if err := DB.Select("id", "aff_code", "aff_quota", "aff_history").First(&user, userId).Error; err != nil {
		return nil, err
	}
	var registered int64
	if err := DB.Model(&User{}).Where("inviter_id = ?", userId).Count(&registered).Error; err != nil {
		return nil, err
	}
	qualified, err := qualifiedReferralCount(DB, userId)
	if err != nil {
		return nil, err
	}
	var pending int64
	if err := DB.Model(&ReferralReward{}).
		Where("inviter_id = ? AND status = ?", userId, ReferralRewardStatusPending).
		Select("COALESCE(SUM(reward_quota), 0)").Scan(&pending).Error; err != nil {
		return nil, err
	}
	if pending < 0 || pending > int64(common.MaxWalletQuota) {
		return nil, errors.New("pending referral reward quota exceeds wallet limits")
	}
	inviteeRewardQuota, err := common.QuotaFromFloatStrict(setting.TelegramChannelBonusAmountUSD * common.QuotaPerUnit)
	if err != nil {
		return nil, err
	}

	return &ReferralOverview{
		ReferralCode:         user.AffCode,
		MembershipCardNumber: referralMembershipCardNumber(user.Id, user.AffCode),
		RegisteredCount:      int(registered),
		QualifiedCount:       qualified,
		AvailableQuota:       user.AffQuota,
		PendingQuota:         int(pending),
		LifetimeQuota:        user.AffHistoryQuota,
		ChannelRewardQuota:   common.QuotaForInviter,
		InviteeRewardQuota:   inviteeRewardQuota,
		QualificationDays:    int(telegramReferralQualificationWindow / (24 * time.Hour)),
		TopUpRewardPercent:   setting.ReferralTopUpRewardPercent,
		Level:                ResolveReferralLevel(qualified),
	}, nil
}

type ReferralRewardListItem struct {
	Id          int    `json:"id"`
	RewardType  string `json:"reward_type"`
	RewardQuota int    `json:"reward_quota"`
	Status      string `json:"status"`
	CreatedAt   int64  `json:"created_at"`
	AvailableAt int64  `json:"available_at"`
	InviteeName string `json:"invitee_name"`
}

func maskReferralInviteeName(value string) string {
	runes := []rune(strings.TrimSpace(value))
	if len(runes) == 0 {
		return "***"
	}
	if len(runes) == 1 {
		return string(runes[0]) + "***"
	}
	return string(runes[:2]) + "***"
}

func ListReferralRewards(inviterId int, offset int, limit int) ([]ReferralRewardListItem, int, error) {
	if err := settleMatureReferralRewards(inviterId, time.Now().Unix()); err != nil {
		return nil, 0, err
	}
	if offset < 0 {
		offset = 0
	}
	if limit <= 0 || limit > 100 {
		limit = 20
	}

	type rewardRow struct {
		ReferralReward
		InviteeName string `gorm:"column:invitee_name"`
	}
	var total int64
	if err := DB.Model(&ReferralReward{}).Where("inviter_id = ?", inviterId).Count(&total).Error; err != nil {
		return nil, 0, err
	}
	var rows []rewardRow
	if err := DB.Model(&ReferralReward{}).
		Where("referral_rewards.inviter_id = ?", inviterId).
		Select("referral_rewards.*, users.username AS invitee_name").
		Joins("LEFT JOIN users ON users.id = referral_rewards.invitee_id").
		Order("referral_rewards.id desc").
		Offset(offset).Limit(limit).Scan(&rows).Error; err != nil {
		return nil, 0, err
	}
	items := make([]ReferralRewardListItem, 0, len(rows))
	for _, row := range rows {
		items = append(items, ReferralRewardListItem{
			Id:          row.Id,
			RewardType:  row.RewardType,
			RewardQuota: row.RewardQuota,
			Status:      row.Status,
			CreatedAt:   row.CreatedAt,
			AvailableAt: row.AvailableAt,
			InviteeName: maskReferralInviteeName(row.InviteeName),
		})
	}
	return items, int(total), nil
}
