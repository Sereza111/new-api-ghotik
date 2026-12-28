package controller

import (
	"maps"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/QuantumNous/new-api/service"
	"github.com/QuantumNous/new-api/setting/ratio_setting"

	"github.com/gin-gonic/gin"
)

func filterPricingByUsableGroups(pricing []model.Pricing, usableGroup map[string]string) []model.Pricing {
	if len(pricing) == 0 {
		return pricing
	}
	if len(usableGroup) == 0 {
		return []model.Pricing{}
	}

	filtered := make([]model.Pricing, 0, len(pricing))
	for _, item := range pricing {
		if common.StringsContains(item.EnableGroup, "all") {
			filtered = append(filtered, item)
			continue
		}
		for _, group := range item.EnableGroup {
			if _, ok := usableGroup[group]; ok {
				filtered = append(filtered, item)
				break
			}
		}
	}
	return filtered
}

type pricingServiceTier struct {
	Tier           string `json:"tier"`
	Multiplier     int    `json:"multiplier"`
	ValidUntil     int64  `json:"valid_until,omitempty"`
	NextMultiplier int    `json:"next_multiplier,omitempty"`
}

// Use only the caller's filtered, token-priced models. Do not mutate the
// cached model list or infer speed prices for custom service_tier expressions.
func pricingServiceTiers(pricing []model.Pricing, now time.Time) map[string][]pricingServiceTier {
	tiers := make(map[string][]pricingServiceTier)
	end := relaycommon.UltraFastPromotionEnd()
	for _, item := range pricing {
		if item.BillingMode != "tiered_expr" || item.BillingExpr == "" || item.QuotaType != 0 ||
			strings.Contains(strings.ToLower(item.BillingExpr), "service_tier") || len(item.BillingPluginVariants) != 0 {
			continue
		}
		for _, speed := range relaycommon.CodexSpeeds(item.ModelName, now) {
			option := pricingServiceTier{Tier: speed.Tier, Multiplier: speed.Multiplier}
			if speed.Tier == "ultrafast" && now.Before(end) {
				if next := relaycommon.UltraFastRate(item.ModelName, end); next != speed.Multiplier {
					option.ValidUntil = end.Unix()
					option.NextMultiplier = next
				}
			}
			tiers[item.ModelName] = append(tiers[item.ModelName], option)
		}
	}
	return tiers
}

func GetPricing(c *gin.Context) {
	pricing := model.GetPricing()
	userId, exists := c.Get("id")
	usableGroup := map[string]string{}
	groupRatio := map[string]float64{}
	maps.Copy(groupRatio, ratio_setting.GetGroupRatioCopy())
	var group string
	if exists {
		user, err := model.GetUserCache(userId.(int))
		if err == nil {
			group = user.Group
			for g := range groupRatio {
				ratio, ok := ratio_setting.GetGroupGroupRatio(group, g)
				if ok {
					groupRatio[g] = ratio
				}
			}
		}
	}

	usableGroup = service.GetUserUsableGroups(group)
	pricing = filterPricingByUsableGroups(pricing, usableGroup)
	// check groupRatio contains usableGroup
	for group := range ratio_setting.GetGroupRatioCopy() {
		if _, ok := usableGroup[group]; !ok {
			delete(groupRatio, group)
		}
	}

	c.JSON(200, gin.H{
		"success":            true,
		"data":               pricing,
		"service_tiers":      pricingServiceTiers(pricing, time.Now()),
		"vendors":            model.GetVendors(),
		"group_ratio":        groupRatio,
		"usable_group":       usableGroup,
		"supported_endpoint": model.GetSupportedEndpointMap(),
		"auto_groups":        service.GetUserAutoGroup(group),
		"pricing_version":    "a42d372ccf0b5dd13ecf71203521f9d2",
	})
}

func ResetModelRatio(c *gin.Context) {
	defaultStr := ratio_setting.DefaultModelRatio2JSONString()
	err := model.UpdateOption("ModelRatio", defaultStr)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	err = ratio_setting.UpdateModelRatioByJSONString(defaultStr)
	if err != nil {
		common.ApiError(c, err)
		return
	}
	common.ApiSuccessT(c, "Model ratios reset", nil)
}
