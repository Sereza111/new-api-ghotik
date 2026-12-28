package helper

import (
	"net/http/httptest"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/constant"
	"github.com/QuantumNous/new-api/pkg/billingexpr"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/QuantumNous/new-api/relaykit/dto"
	"github.com/QuantumNous/new-api/service"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/require"
)

func TestSpeedTariffSettlement(t *testing.T) {
	start := time.Date(2027, 3, 1, 7, 59, 59, 0, time.UTC)
	for _, tc := range []struct {
		name, model, requested, forwarded, observed string
		oauth, after                                bool
		want                                        int
	}{
		{"fast", "gpt-6.2-sol", "priority", "priority", "default", true, false, 2},
		{"fast alias", "gpt-5.6-sol", "fast", "fast", "priority", true, false, 2},
		{"promo", "gpt-6.2-sol", "ultrafast", "ultrafast", "default", true, false, 3},
		{"regular", "gpt-6.2-astra", "ultrafast", "ultrafast", "default", true, true, 6},
		{"other ultra", "gpt-6-astra", "ultrafast", "ultrafast", "ultrafast", false, false, 6},
		{"missing provider value", "gpt-6.1-sol", "ultrafast", "ultrafast", "", true, false, 6},
		{"filtered", "gpt-6.3-astra", "priority", "", "default", true, false, 1},
		{"cheaper reply", "gpt-6.2-sol", "ultrafast", "ultrafast", "priority", true, false, 2},
		{"public downgrade", "gpt-6.2-sol", "ultrafast", "ultrafast", "default", false, false, 1},
		{"explicit standard", "gpt-6.2-sol", "priority", "priority", "standard", true, false, 1},
		{"no upgrade", "gpt-6.2-sol", "default", "priority", "priority", true, false, 1},
	} {
		t.Run(tc.name, func(t *testing.T) {
			info := &relaycommon.RelayInfo{StartTime: start, OriginModelName: tc.model, Request: &dto.OpenAIResponsesRequest{Model: tc.model, ServiceTier: tc.requested}}
			if tc.after {
				info.StartTime = start.Add(time.Second)
			}
			input := billingexpr.RequestInput{Body: []byte(`{"service_tier":"ultrafast"}`)}
			expr, err := info.PriceServiceTier(tc.model, `v1:len <= 272000 ? tier("short", p * 0.08 + c * 0.4 + cr * 0.008) : tier("long", p * 0.16 + c * 0.6 + cr * 0.016)`, &input)
			require.NoError(t, err)
			info.BillingRequestInput = &input
			info.TieredBillingSnapshot = &billingexpr.BillingSnapshot{BillingMode: "tiered_expr", ExprString: expr, ExprHash: billingexpr.ExprHashString(expr), GroupRatio: 1, QuotaPerUnit: 500000}
			c, _ := gin.CreateTestContext(httptest.NewRecorder())
			common.SetContextKey(c, constant.ContextKeyChannelId, 2)
			common.SetContextKey(c, constant.ContextKeyChannelName, "GPT-PLUS")
			info.InitChannelMeta(c)
			info.ObserveProviderServiceTier([]byte(`{"service_tier":"ultrafast"}`))
			if !tc.oauth {
				common.SetContextKey(c, constant.ContextKeyChannelId, 12)
			}
			info.InitChannelMeta(c)
			info.ObserveForwardedTier([]byte(`{"service_tier":"` + tc.forwarded + `"}`))
			if tc.observed != "" {
				info.ObserveProviderServiceTier([]byte(`{"response":{"service_tier":"auto"}}`))
				info.ObserveProviderServiceTier([]byte(`{"response":{"service_tier":"` + tc.observed + `"}}`))
			}
			ok, quota, result := service.TryTieredSettle(info, billingexpr.TokenParams{P: 5076, C: 5, Len: 5076})
			require.True(t, ok)
			require.NotNil(t, result)
			require.Equal(t, "short", result.MatchedTier)
			require.Equal(t, map[int]int{1: 204, 2: 408, 3: 612, 6: 1224}[tc.want], quota)
			require.Equal(t, tc.want, info.Speed.Multiplier)
			require.Equal(t, tc.observed, info.Speed.Provider)
			_, quota, result = service.TryTieredSettle(info, billingexpr.TokenParams{P: 200000, C: 20000, Len: 300000, CR: 100000})
			require.Equal(t, "long", result.MatchedTier)
			require.Equal(t, 22800*tc.want, quota)
		})
	}
}
func TestCodexSpeedPriceChange(t *testing.T) {
	cutover := time.Date(2027, 3, 1, 8, 0, 0, 0, time.UTC)
	for _, tc := range []struct {
		id    string
		when  time.Time
		valid bool
	}{
		{"gpt-6.2-sol-vl-ultrafast-x3", cutover.Add(-time.Nanosecond), true},
		{"gpt-6.2-sol-vl-ultrafast-x3", cutover, false},
		{"gpt-6.2-sol-vl-ultrafast-x6", cutover.Add(-time.Nanosecond), false},
		{"gpt-6.2-sol-vl-ultrafast-x6", cutover, true},
	} {
		base, tier, err := relaycommon.ResolveCodexSpeed(tc.id, []byte(`{"model":"`+tc.id+`"}`), tc.when)
		if !tc.valid {
			require.Error(t, err)
			continue
		}
		require.NoError(t, err)
		require.Equal(t, "gpt-6.2-sol", base)
		require.Equal(t, "ultrafast", tier)
	}
}

func TestSpeedTariffBoundaries(t *testing.T) {
	info := &relaycommon.RelayInfo{Request: &dto.OpenAIResponsesRequest{ServiceTier: "ultrafast"}}
	for _, expr := range []string{`tier("base",p)*(param("service_tier")=="ultrafast"?4:1)`, `tier("base",p)`} {
		model := "gpt-6.2-sol"
		if expr == `tier("base",p)` {
			model = "grok-4.7"
		}
		got, err := info.PriceServiceTier(model, expr, &billingexpr.RequestInput{})
		require.NoError(t, err)
		require.Equal(t, expr, got)
		require.Nil(t, info.Speed)
	}
	_, err := info.PriceServiceTier("gpt-6.3-astra", "p * 0.1", &billingexpr.RequestInput{})
	require.Error(t, err)
}
