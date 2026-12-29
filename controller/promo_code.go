package controller

import (
	"strconv"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/logger"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
)

func GetPromoCodes(c *gin.Context) {
	page := common.GetPageQuery(c)
	rows, total, err := model.GetPromoCodes(page.GetStartIdx(), page.GetPageSize())
	if err != nil {
		common.ApiErrorT(c, "Failed to load redemption codes")
		return
	}
	page.SetItems(rows)
	page.SetTotal(int(total))
	common.ApiSuccess(c, page)
}

func AddPromoCode(c *gin.Context) {
	if !operation_setting.IsPaymentComplianceConfirmed() {
		common.ApiErrorT(c, "Payment, redemption, subscription, and invitation reward features are disabled. The administrator must confirm compliance terms before enabling them.")
		return
	}
	var req struct {
		Code              string `json:"code"`
		Quota             int    `json:"quota"`
		MaxClaims         int    `json:"max_claims"`
		MaxAccountAgeDays int    `json:"max_account_age_days"`
		ExpiredTime       int64  `json:"expired_time"`
	}
	if err := c.ShouldBindJSON(&req); err != nil {
		common.ApiErrorT(c, "Invalid request")
		return
	}
	promo, err := model.CreatePromoCode(model.PromoCode{
		Code: req.Code, CreatedBy: c.GetInt("id"), Quota: req.Quota,
		MaxClaims: req.MaxClaims, MaxAccountAgeDays: req.MaxAccountAgeDays,
		ExpiredTime: req.ExpiredTime,
	})
	if err != nil {
		if _, ok := err.(*common.Message); ok {
			common.ApiError(c, err)
		} else {
			common.ApiErrorT(c, "Failed to create redemption code, please try again later")
		}
		return
	}
	recordManageAudit(c, "redemption.promo_create", map[string]any{
		"id": promo.Id, "quota": logger.FormatQuota(promo.Quota), "count": promo.MaxClaims,
		"max_account_age_days": promo.MaxAccountAgeDays, "expired_time": promo.ExpiredTime,
	})
	common.ApiSuccess(c, promo)
}

func SetPromoCodeActive(c *gin.Context) {
	id, err := strconv.Atoi(c.Param("id"))
	var req struct {
		Active *bool `json:"active"`
	}
	if err != nil || id <= 0 || c.ShouldBindJSON(&req) != nil || req.Active == nil {
		common.ApiErrorT(c, "Invalid request")
		return
	}
	action := "redemption.promo_pause"
	if *req.Active {
		if !operation_setting.IsPaymentComplianceConfirmed() {
			common.ApiErrorT(c, "Payment, redemption, subscription, and invitation reward features are disabled. The administrator must confirm compliance terms before enabling them.")
			return
		}
		action = "redemption.promo_resume"
	}
	if err := model.SetPromoCodeActive(id, *req.Active); err != nil {
		if _, ok := err.(*common.Message); ok {
			common.ApiError(c, err)
		} else {
			common.ApiErrorT(c, "Failed to update redemption code status")
		}
		return
	}
	recordManageAudit(c, action, map[string]any{"id": id})
	common.ApiSuccess(c, nil)
}
