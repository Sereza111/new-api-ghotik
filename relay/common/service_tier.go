package common

import (
	"fmt"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/pkg/billingexpr"
	"github.com/QuantumNous/new-api/relaykit/dto"
	"github.com/tidwall/gjson"
)

// This policy applies to VL's GPT token tariffs only. No user-controlled
// header, group or request parameter can select the OAuth exception.
type ServiceTier struct {
	Requested  string `json:"requested_service_tier"`
	Forwarded  string `json:"forwarded_service_tier,omitempty"`
	Provider   string `json:"provider_service_tier,omitempty"`
	Billed     string `json:"effective_service_tier"`
	Multiplier int    `json:"service_tier_multiplier"`
	oauth      bool
	ultra      int
}

func SupportsFast(model string) bool {
	switch model {
	case "gpt-6.3-astra", "gpt-6.2-sol", "gpt-6.2-astra", "gpt-6.1-sol", "gpt-6.1-terra", "gpt-6-astra", "gpt-6-sol", "gpt-6-luna", "gpt-5.6-sol", "gpt-5.6-terra", "gpt-5.6-luna":
		return true
	}
	return false
}

// UltraFastPromotionEnd is shared by the tariff and its public price preview.
func UltraFastPromotionEnd() time.Time {
	// 00:00 Pacific time on 1 March (PST).
	return time.Date(2027, 3, 1, 8, 0, 0, 0, time.UTC)
}

func UltraFastRate(model string, start time.Time) int {
	switch model {
	case "gpt-6.2-astra", "gpt-6.2-sol":
		if start.Before(UltraFastPromotionEnd()) {
			return 3
		}
		return 6
	case "gpt-6-astra", "gpt-6.1-sol":
		return 6
	}
	return 0
}

func knownTier(t string) string {
	switch t = strings.ToLower(strings.TrimSpace(t)); t {
	case "auto", "default", "standard", "scale", "flex", "fast", "priority", "ultrafast":
		return t
	}
	return ""
}

// Use the validated request where available. In particular, do not treat
// service_tier fields inside the user's prompt or tool arguments as a tier.
func (info *RelayInfo) requestedTier(input billingexpr.RequestInput) string {
	switch r := info.Request.(type) {
	case *dto.OpenAIResponsesRequest:
		return knownTier(r.ServiceTier)
	case *dto.OpenAIResponsesCompactionRequest:
		return knownTier(r.ServiceTier)
	case *dto.GeneralOpenAIRequest:
		var tier string
		if len(r.ServiceTier) != 0 {
			_ = common.Unmarshal(r.ServiceTier, &tier)
		}
		return knownTier(tier)
	case *dto.ClaudeRequest:
		return knownTier(r.ServiceTier)
	case nil:
		return knownTier(gjson.GetBytes(input.Body, "service_tier").Str)
	}
	return ""
}

func (info *RelayInfo) PriceServiceTier(model, expr string, input *billingexpr.RequestInput) (string, error) {
	if !SupportsFast(model) || strings.Contains(strings.ToLower(expr), "service_tier") {
		return expr, nil
	}
	if info.Speed == nil {
		requested := info.requestedTier(*input)
		if requested == "" {
			requested = "default"
		}
		start := info.StartTime
		if start.IsZero() {
			start = time.Now()
		}
		ultra := UltraFastRate(model, start)
		if requested == "ultrafast" && ultra == 0 {
			return "", fmt.Errorf("service_tier ultrafast is unavailable for %s", model)
		}
		info.Speed = &ServiceTier{Requested: requested, ultra: ultra}
	}
	tier := info.Speed
	tier.setRate(tier.rate(tier.Requested))
	if tier.Multiplier == 1 {
		return expr, nil
	}
	input.ServiceTier = tier.Billed
	// Use the ordinary expression engine and its rule trace. Multipliers are
	// applied to all parts of token cost before group ratios and final rounding.
	_, body := billingexpr.ParseExprVersion(expr)
	rules := ` * (param("service_tier") == "priority" ? 2 : 1)`
	if tier.Requested == "ultrafast" {
		rules += fmt.Sprintf(` * (param("service_tier") == "ultrafast" ? %d : 1)`, tier.ultra)
	}
	return strings.TrimSuffix(expr, body) + "(" + body + ")" + rules, nil
}
func (s *ServiceTier) rate(t string) int {
	switch t {
	case "fast", "priority":
		return 2
	case "ultrafast":
		return max(1, s.ultra)
	}
	return 1
}
func (s *ServiceTier) setRate(rate int) {
	s.Multiplier = rate
	s.Billed = "default"
	if rate == 2 {
		s.Billed = "priority"
	} else if rate > 2 {
		s.Billed = "ultrafast"
	}
}

func (info *RelayInfo) resetServiceTier(channelName string) {
	if s := info.Speed; s != nil {
		s.Forwarded = ""
		s.Provider = ""
		s.oauth = info.ChannelMeta != nil && info.ChannelMeta.ChannelId == 2 && channelName == "GPT-PLUS"
	}
}

func (info *RelayInfo) ObserveForwardedTier(body []byte) {
	if info != nil && info.Speed != nil {
		info.Speed.Forwarded = knownTier(gjson.GetBytes(body, "service_tier").Str)
	}
}

// Accept only protocol fields, never free-form payloads. A response.created
// frame can contain "auto" before the authoritative terminal frame arrives.
func (info *RelayInfo) ObserveProviderServiceTier(body []byte) {
	if info == nil || info.Speed == nil {
		return
	}
	tier := knownTier(gjson.GetBytes(body, "service_tier").Str)
	if tier == "" {
		tier = knownTier(gjson.GetBytes(body, "response.service_tier").Str)
	}
	if tier != "" {
		info.Speed.Provider = tier
	}
}

// Following Sub2API, ignore only OAuth's synthetic "default". Otherwise
// downgrade to an explicitly cheaper response. Never bill a higher tier than
// the request or the final outgoing body, including across channel retries.
func (info *RelayInfo) SettleServiceTier(input *billingexpr.RequestInput) {
	s := info.Speed
	if s == nil || input.ServiceTier == "" {
		return
	}
	rate := min(s.rate(s.Requested), s.rate(s.Forwarded))
	if s.Provider != "" && !(s.Provider == "default" && s.oauth) {
		rate = min(rate, s.rate(s.Provider))
	}
	s.setRate(rate)
	input.ServiceTier = s.Billed
}
