package model

import (
	"errors"
	"regexp"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/logger"
	"gorm.io/gorm"
	"gorm.io/gorm/clause"
)

// Shared codes live outside redemptions. A rollback to a build that only
// understands single-use keys must never pay out a promotion without its rules.
type PromoCode struct {
	Id                int    `json:"id" gorm:"primaryKey"`
	Code              string `json:"code" gorm:"size:24;not null;uniqueIndex"`
	CreatedBy         int    `json:"created_by" gorm:"not null"`
	CreatedAt         int64  `json:"created_at" gorm:"bigint;not null"`
	ExpiredTime       int64  `json:"expired_time" gorm:"bigint;not null"`
	Quota             int    `json:"quota" gorm:"not null"`
	MaxClaims         int    `json:"max_claims" gorm:"not null"`
	ClaimedCount      int    `json:"claimed_count" gorm:"not null"`
	MaxAccountAgeDays int    `json:"max_account_age_days" gorm:"not null"`
	Active            bool   `json:"active" gorm:"not null"`
}

// The pair is unique across all application replicas, including after a pause.
type PromoClaim struct {
	PromoCodeId int   `gorm:"primaryKey;autoIncrement:false"`
	UserId      int   `gorm:"primaryKey;autoIncrement:false"`
	Quota       int   `gorm:"not null"`
	CreatedAt   int64 `gorm:"bigint;not null"`
}

var promoCodePattern = regexp.MustCompile("^[a-zA-Z0-9][a-zA-Z0-9_-]{2,23}$")
var errNotPromoCode = errors.New("unknown promo code")

func CreatePromoCode(p PromoCode) (*PromoCode, error) {
	p.Code = strings.TrimSpace(p.Code)
	if !promoCodePattern.MatchString(p.Code) {
		return nil, common.NewMessage("Use 3–24 Latin letters, digits, underscores or hyphens. Start with a letter or digit.")
	}
	p.Code = strings.ToLower(p.Code)
	now := common.GetTimestamp()
	if p.CreatedBy <= 0 || p.MaxClaims < 1 || p.MaxClaims > 1000000 ||
		p.MaxAccountAgeDays < 1 || p.MaxAccountAgeDays > 365 || p.ExpiredTime <= now ||
		p.Quota <= 0 || p.Quota > common.MaxWalletQuota/p.MaxClaims {
		return nil, common.NewMessage("Check the bonus amount, claim limit, account age and expiration date.")
	}
	// Old imported keys can be shorter than a generated 32-character key.
	var count int64
	if err := DB.Unscoped().Model(&Redemption{}).
		Where("LOWER(?) = ?", clause.Column{Name: "key"}, p.Code).Count(&count).Error; err != nil {
		return nil, err
	}
	if count > 0 {
		return nil, common.NewMessage("This code is already in use.")
	}
	p.Id, p.CreatedAt, p.ClaimedCount, p.Active = 0, now, 0, true
	result := DB.Clauses(clause.OnConflict{DoNothing: true}).Create(&p)
	if result.Error != nil {
		return nil, result.Error
	}
	if result.RowsAffected != 1 || p.Id == 0 {
		return nil, common.NewMessage("This code is already in use.")
	}
	return &p, nil
}

func GetPromoCodes(offset, limit int) ([]PromoCode, int64, error) {
	var total int64
	var rows []PromoCode
	if err := DB.Model(&PromoCode{}).Count(&total).Error; err != nil {
		return nil, 0, err
	}
	err := DB.Order("id desc").Offset(offset).Limit(limit).Find(&rows).Error
	return rows, total, err
}

// Keep the financial terms and the ledger immutable when pausing or resuming.
func SetPromoCodeActive(id int, active bool) error {
	query := DB.Model(&PromoCode{}).Where("id = ? AND active = ?", id, !active)
	if active {
		query = query.Where("expired_time >= ? AND claimed_count < max_claims", common.GetTimestamp())
	}
	result := query.UpdateColumn("active", active)
	if result.Error != nil {
		return result.Error
	}
	if result.RowsAffected != 1 {
		return common.NewMessage("The promo code has changed or ended. Refresh the list.")
	}
	return nil
}

func (p PromoCode) eligible(createdAt, now int64) bool {
	return p.Active && p.ExpiredTime >= now && p.MaxAccountAgeDays > 0 &&
		p.MaxAccountAgeDays <= 365 && createdAt > 0 && createdAt <= now &&
		now-createdAt <= int64(p.MaxAccountAgeDays)*86400
}

func redeemPromoCode(code string, userId int) (int, error) {
	var p PromoCode
	err := DB.Transaction(func(tx *gorm.DB) error {
		// Reserve a slot with a conditional write first. SQLite also serializes
		// this operation, without upgrading an existing deferred read lock.
		result := tx.Model(&PromoCode{}).
			Where("code = ? AND active = ? AND expired_time >= ? AND claimed_count < max_claims", code, true, common.GetTimestamp()).
			UpdateColumn("claimed_count", gorm.Expr("claimed_count + 1"))
		if result.Error != nil {
			return result.Error
		}
		if result.RowsAffected == 0 {
			return errNotPromoCode
		}
		if err := tx.Where("code = ?", code).First(&p).Error; err != nil {
			return err
		}
		var user User
		if err := lockForUpdate(tx).Select("id", "created_at", "status").First(&user, userId).Error; err != nil {
			return err
		}
		now := common.GetTimestamp()
		if user.Status != common.UserStatusEnabled || !p.eligible(user.CreatedAt, now) {
			return ErrRedeemFailed
		}
		// The reservation already holds the campaign row. Avoid a noisy duplicate
		// key error on a repeated click, but retain the database constraint.
		var existing int64
		if err := tx.Model(&PromoClaim{}).Where("promo_code_id = ? AND user_id = ?", p.Id, userId).Count(&existing).Error; err != nil {
			return err
		}
		if existing != 0 {
			return ErrRedeemFailed
		}
		claim := PromoClaim{PromoCodeId: p.Id, UserId: userId, Quota: p.Quota, CreatedAt: now}
		if err := tx.Create(&claim).Error; err != nil {
			return err
		}
		// This is a bonus. Do not create a paid order or a referral commission.
		return creditTopUpQuota(tx, userId, p.Quota, nil)
	})
	if errors.Is(err, errNotPromoCode) {
		return 0, err
	}
	if err != nil {
		return 0, ErrRedeemFailed
	}
	syncCreditUserQuotaCache(userId, p.Quota, common.LogText("redemption"))
	RecordLog(userId, LogTypeTopup, common.NewMessage("Received {{quota}} with promo code ID {{id}}", map[string]any{"quota": logger.FormatQuota(p.Quota), "id": p.Id}))
	return p.Quota, nil
}
