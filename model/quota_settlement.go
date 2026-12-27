package model

import (
	"errors"
	"fmt"
	"math"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"gorm.io/gorm"
)

// Retrying or compensating a transaction whose COMMIT may have succeeded
// can bill or credit twice. Keep this distinct from a rolled back statement.
var ErrSettlementCommitUnknown = errors.New("quota settlement commit outcome unknown")

// SettlementToken only describes a money-denominated token. Playground,
// raw-token and reseller requests do not pass a token to the funding SQL.
type SettlementToken struct {
	ID        int
	UserID    int
	Key       string
	Unlimited bool
}

func (token *SettlementToken) invalidate() {
	if token != nil && common.RedisEnabled {
		if err := invalidateTokenCacheForMutation(strings.TrimPrefix(token.Key, "sk-")); err != nil {
			common.SysError(fmt.Sprintf("failed to invalidate quota for token %d: %v", token.ID, err))
		}
	}
}

// A positive delta is a charge. During a reservation the balance check
// belongs in the UPDATE, even when Redis holds a larger, stale balance.
// Completed requests may have exceeded the estimate or outlived their key.
func (token *SettlementToken) adjust(tx *gorm.DB, delta int, reserve bool) error {
	if token == nil || delta == 0 {
		return nil
	}
	if token.ID <= 0 || delta == math.MinInt || (reserve && delta < 0) {
		return errors.New("invalid token quota adjustment")
	}
	query := tx.Model(&Token{}).Where("id = ?", token.ID)
	if token.UserID > 0 {
		query = query.Where("user_id = ?", token.UserID)
	}
	if !reserve {
		query = query.Unscoped()
	} else if !token.Unlimited {
		query = query.Where("remain_quota >= ?", delta)
	}
	result := query.Updates(map[string]any{
		"remain_quota":  gorm.Expr("remain_quota - ?", delta),
		"used_quota":    gorm.Expr("used_quota + ?", delta),
		"accessed_time": common.GetTimestamp(),
	})
	if result.Error != nil {
		return result.Error
	}
	if result.RowsAffected == 1 {
		return nil
	}
	if reserve && !token.Unlimited {
		var count int64
		if err := tx.Model(&Token{}).Where("id = ?", token.ID).Count(&count).Error; err != nil {
			return err
		}
		if count > 0 {
			return ErrTokenQuotaInsufficient
		}
	}
	return gorm.ErrRecordNotFound
}

// Keep balance writes synchronous in batch mode. Redis is a derivative
// cache in VL. Never publish uncommitted changes or add a delta twice to
// a hash that another reader may already have rebuilt from SQL.
func settlementTransaction(walletID int, token *SettlementToken, apply func(*gorm.DB) error) error {
	committing := false
	err := DB.Transaction(func(tx *gorm.DB) error {
		if err := apply(tx); err != nil {
			return err
		}
		committing = true
		return nil
	})
	if !committing {
		return err
	}
	if walletID > 0 {
		if cacheErr := invalidateUserCache(walletID); cacheErr != nil {
			common.SysError(fmt.Sprintf("failed to invalidate wallet %d: %v", walletID, cacheErr))
		}
	}
	token.invalidate()
	if err != nil {
		return fmt.Errorf("%w: %w", ErrSettlementCommitUnknown, err)
	}
	return nil
}

var errWalletReserveInsufficient = errors.New("insufficient wallet balance")

func adjustWallet(userID, delta int, token *SettlementToken, reserveToken, checkBalance bool, ceiling int) error {
	if delta == 0 {
		return nil
	}
	if userID <= 0 || delta == math.MinInt || (token != nil && token.UserID != userID) {
		return errors.New("invalid wallet adjustment")
	}
	return settlementTransaction(userID, token, func(tx *gorm.DB) error {
		if delta < 0 {
			if err := increaseUserQuotaTx(tx, userID, -delta, ceiling); err != nil {
				return err
			}
		} else {
			query := tx.Model(&User{}).Where("id = ?", userID)
			if checkBalance {
				query = query.Where("quota >= ?", delta)
			}
			result := query.Update("quota", gorm.Expr("quota - ?", delta))
			if result.Error != nil {
				return result.Error
			}
			if result.RowsAffected != 1 {
				if checkBalance {
					return errWalletReserveInsufficient
				}
				return gorm.ErrRecordNotFound
			}
		}
		return token.adjust(tx, delta, reserveToken)
	})
}

// SettleWalletQuota is for legacy charges without a reservation. Only a
// WalletReservation may release a verified hold above the credit ceiling.
func SettleWalletQuota(userID, delta int, token *SettlementToken) error {
	return adjustWallet(userID, delta, token, false, false, common.MaxWalletQuota)
}

func (r *WalletReservation) Settle(delta int) error {
	if delta < 0 {
		return r.Release(-delta)
	}
	return SettleWalletQuota(r.userID, delta, r.token)
}

func AdjustSubscriptionQuota(id int, delta int, token *SettlementToken, reserve bool) error {
	if id <= 0 {
		return errors.New("invalid userSubscriptionId")
	}
	if delta == 0 {
		return nil
	}
	return settlementTransaction(0, token, func(tx *gorm.DB) error {
		if err := postConsumeUserSubscriptionDeltaTx(tx, id, int64(delta)); err != nil {
			return err
		}
		return token.adjust(tx, delta, reserve)
	})
}
