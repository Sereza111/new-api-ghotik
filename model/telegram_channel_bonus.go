package model

import (
	"errors"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

var (
	ErrTelegramChannelBonusAlreadyClaimed   = errors.New("telegram channel bonus already claimed")
	ErrTelegramChannelBonusUserNotFound     = errors.New("telegram account is not linked")
	ErrTelegramChannelBonusUserDisabled     = errors.New("user is disabled")
	ErrTelegramChannelBonusReferralRequired = errors.New("a valid referral invitation is required")
)

type TelegramChannelBonus struct {
	Id               int    `json:"id" gorm:"primaryKey"`
	UserId           int    `json:"user_id" gorm:"not null;uniqueIndex"`
	TelegramId       string `json:"telegram_id" gorm:"type:varchar(32);not null;uniqueIndex"`
	Channel          string `json:"channel" gorm:"type:varchar(128);not null"`
	QuotaAwarded     int    `json:"quota_awarded" gorm:"not null"`
	CreatedAt        int64  `json:"created_at" gorm:"bigint;not null"`
	RevokedAt        int64  `json:"revoked_at" gorm:"bigint;not null;default:0"`
	RevocationReason string `json:"revocation_reason" gorm:"type:varchar(64)"`
}

func GetTelegramChannelBonusByTelegramId(telegramId string) (*TelegramChannelBonus, error) {
	telegramId = strings.TrimSpace(telegramId)
	if telegramId == "" {
		return nil, errors.New("invalid telegram id")
	}
	bonus := &TelegramChannelBonus{}
	if err := DB.Where("telegram_id = ?", telegramId).First(bonus).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return nil, nil
		}
		return nil, err
	}
	return bonus, nil
}

func (TelegramChannelBonus) TableName() string {
	return "telegram_channel_bonuses"
}

func ClaimTelegramChannelBonus(telegramId string, channel string, quota int) (*TelegramChannelBonus, error) {
	telegramId = strings.TrimSpace(telegramId)
	channel = strings.TrimSpace(channel)
	if telegramId == "" || channel == "" || quota <= 0 {
		return nil, errors.New("invalid telegram channel bonus claim")
	}

	bonus := &TelegramChannelBonus{}
	alreadyClaimed := false
	err := DB.Transaction(func(tx *gorm.DB) error {
		reconcileExistingBonus := func(existingBonus *TelegramChannelBonus) error {
			*bonus = *existingBonus

			var promotion ReferralReward
			promotionErr := lockForUpdate(tx).
				Where("reward_type = ? AND source_id = ?", ReferralRewardTypeTelegramPromotion, bonus.Id).
				First(&promotion).Error
			if promotionErr != nil && !errors.Is(promotionErr, gorm.ErrRecordNotFound) {
				return promotionErr
			}

			var user User
			if err := lockForUpdate(tx).First(&user, bonus.UserId).Error; err != nil {
				if errors.Is(err, gorm.ErrRecordNotFound) {
					return ErrTelegramChannelBonusUserNotFound
				}
				return err
			}
			if user.Status != common.UserStatusEnabled {
				return ErrTelegramChannelBonusUserDisabled
			}

			if promotionErr == nil {
				if bonus.RevokedAt != 0 && promotion.Status == ReferralRewardStatusPending {
					reason := strings.TrimSpace(bonus.RevocationReason)
					if reason == "" {
						reason = "left_channel"
					}
					if err := revokeTelegramPromotionWithTx(tx, bonus, &promotion, bonus.RevokedAt, reason); err != nil {
						return err
					}
				}
				alreadyClaimed = true
				return nil
			}
			if err := reconcileTelegramReferralRewardWithTx(tx, &user, bonus); err != nil {
				return err
			}
			alreadyClaimed = true
			return nil
		}

		var existingBonus TelegramChannelBonus
		bonusErr := lockForUpdate(tx).Where("telegram_id = ?", telegramId).First(&existingBonus).Error
		if bonusErr == nil {
			return reconcileExistingBonus(&existingBonus)
		}
		if !errors.Is(bonusErr, gorm.ErrRecordNotFound) {
			return bonusErr
		}

		var user User
		if err := tx.Where("telegram_id = ?", telegramId).First(&user).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return ErrTelegramChannelBonusUserNotFound
			}
			return err
		}
		bonusErr = lockForUpdate(tx).Where("user_id = ?", user.Id).First(&existingBonus).Error
		if bonusErr == nil {
			return reconcileExistingBonus(&existingBonus)
		}
		if !errors.Is(bonusErr, gorm.ErrRecordNotFound) {
			return bonusErr
		}
		if err := lockForUpdate(tx).Where("id = ? AND telegram_id = ?", user.Id, telegramId).First(&user).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return ErrTelegramChannelBonusUserNotFound
			}
			return err
		}
		if user.Status != common.UserStatusEnabled {
			return ErrTelegramChannelBonusUserDisabled
		}

		if user.InviterId <= 0 || user.InviterId == user.Id {
			return ErrTelegramChannelBonusReferralRequired
		}

		*bonus = TelegramChannelBonus{
			UserId:       user.Id,
			TelegramId:   telegramId,
			Channel:      channel,
			QuotaAwarded: quota,
			CreatedAt:    time.Now().Unix(),
		}
		result := tx.Clauses(clause.OnConflict{DoNothing: true}).Create(bonus)
		if result.Error != nil {
			return result.Error
		}
		if result.RowsAffected == 0 {
			if err := lockForUpdate(tx).
				Where("user_id = ? OR telegram_id = ?", user.Id, telegramId).
				First(&existingBonus).Error; err != nil {
				return err
			}
			return reconcileExistingBonus(&existingBonus)
		}
		if err := createTelegramPromotionRewardWithTx(tx, &user, bonus); err != nil {
			return err
		}
		return nil
	})
	if err != nil {
		return nil, err
	}
	if alreadyClaimed {
		return bonus, ErrTelegramChannelBonusAlreadyClaimed
	}

	return bonus, nil
}

func RevokeTelegramChannelBonus(
	telegramId string,
	channel string,
	now time.Time,
	revocationWindow time.Duration,
) (*TelegramChannelBonus, bool, error) {
	telegramId = strings.TrimSpace(telegramId)
	channel = strings.TrimSpace(channel)
	if telegramId == "" || channel == "" || now.IsZero() || revocationWindow <= 0 {
		return nil, false, errors.New("invalid telegram channel bonus revocation")
	}

	bonus := &TelegramChannelBonus{}
	debitedUserId := 0
	changed := false
	err := DB.Transaction(func(tx *gorm.DB) error {
		if err := lockForUpdate(tx).Where("telegram_id = ? AND channel = ?", telegramId, channel).First(bonus).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return nil
			}
			return err
		}

		var promotion ReferralReward
		promotionErr := lockForUpdate(tx).
			Where("reward_type = ? AND source_id = ?", ReferralRewardTypeTelegramPromotion, bonus.Id).
			First(&promotion).Error
		isHeldPromotion := promotionErr == nil
		if promotionErr != nil && !errors.Is(promotionErr, gorm.ErrRecordNotFound) {
			return promotionErr
		}
		if isHeldPromotion {
			if bonus.RevokedAt != 0 {
				reason := strings.TrimSpace(bonus.RevocationReason)
				if reason == "" {
					reason = "left_channel"
				}
				return revokeTelegramPromotionWithTx(tx, bonus, &promotion, bonus.RevokedAt, reason)
			}

			cutoff := now.Add(-revocationWindow).Unix()
			if bonus.CreatedAt <= cutoff || bonus.CreatedAt > now.Unix() {
				return nil
			}
			if err := revokeTelegramPromotionWithTx(tx, bonus, &promotion, now.Unix(), "left_channel"); err != nil {
				return err
			}
			changed = true
			return nil
		}

		var user User
		if err := lockForUpdate(tx).First(&user, bonus.UserId).Error; err != nil {
			if errors.Is(err, gorm.ErrRecordNotFound) {
				return nil
			}
			return err
		}
		if bonus.RevokedAt != 0 {
			return reconcileTelegramReferralRewardWithTx(tx, &user, bonus)
		}

		cutoff := now.Add(-revocationWindow).Unix()
		if bonus.CreatedAt <= cutoff || bonus.CreatedAt > now.Unix() {
			return nil
		}

		if err := reconcileTelegramReferralRewardWithTx(tx, &user, bonus); err != nil {
			return err
		}

		result := tx.Model(&TelegramChannelBonus{}).
			Where("id = ? AND revoked_at = ?", bonus.Id, 0).
			Updates(map[string]any{
				"revoked_at":        now.Unix(),
				"revocation_reason": "left_channel",
			})
		if result.Error != nil {
			return result.Error
		}
		if result.RowsAffected != 1 {
			return nil
		}
		bonus.RevokedAt = now.Unix()
		bonus.RevocationReason = "left_channel"
		if err := revokeTelegramReferralRewardWithTx(tx, bonus.Id, bonus.RevokedAt, bonus.RevocationReason); err != nil {
			return err
		}
		if err := tx.Model(&User{}).
			Where("id = ?", user.Id).
			Update("quota", gorm.Expr("quota - ?", bonus.QuotaAwarded)).Error; err != nil {
			return err
		}
		debitedUserId = user.Id
		changed = true
		return nil
	})
	if err != nil {
		return nil, false, err
	}
	if !changed {
		return bonus, false, nil
	}
	if debitedUserId == 0 {
		return bonus, true, nil
	}

	if err := cacheDecrUserQuota(debitedUserId, int64(bonus.QuotaAwarded)); err != nil {
		common.SysLog("failed to sync telegram channel bonus revocation to user quota cache: " + err.Error())
		if invalidateErr := invalidateUserCache(debitedUserId); invalidateErr != nil {
			common.SysLog("failed to invalidate user cache after telegram channel bonus revocation: " + invalidateErr.Error())
		}
	}
	return bonus, true, nil
}
