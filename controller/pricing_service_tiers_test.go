package controller

import (
	"reflect"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/model"
)

func TestPricingServiceTiers(t *testing.T) {
	makePrice := func(name string) model.Pricing {
		return model.Pricing{ModelName: name, BillingMode: "tiered_expr", BillingExpr: `tier("short", p * 0.1)`, EnableGroup: []string{"GPT"}}
	}
	hidden := makePrice("gpt-6.2-astra")
	hidden.EnableGroup = []string{"private"}
	custom := makePrice("gpt-6-luna")
	custom.BillingExpr += ` * (param("service_tier") == "priority" ? 9 : 1)`
	perCall := makePrice("gpt-5.6-sol")
	perCall.QuotaType = 1
	models := filterPricingByUsableGroups([]model.Pricing{
		makePrice("gpt-6.2-sol"), makePrice("gpt-6.3-astra"), makePrice("gpt-6.1-sol"),
		makePrice("grok-4.7"), hidden, custom, perCall, {ModelName: "gpt-6-astra", EnableGroup: []string{"GPT"}},
	}, map[string]string{"GPT": "GPT"})
	end := time.Date(2027, 3, 1, 8, 0, 0, 0, time.UTC)
	fast := pricingServiceTier{Tier: "priority", Multiplier: 2}
	ultra := pricingServiceTier{Tier: "ultrafast", Multiplier: 6}
	promo := pricingServiceTier{Tier: "ultrafast", Multiplier: 3, ValidUntil: end.Unix(), NextMultiplier: 6}
	want := map[string][]pricingServiceTier{
		"gpt-6.3-astra": {fast},
		"gpt-6.2-sol":   {fast, promo},
		"gpt-6.1-sol":   {fast, ultra},
	}
	if got := pricingServiceTiers(models, end.Add(-time.Nanosecond)); !reflect.DeepEqual(got, want) {
		t.Fatalf("before promotion end: %+v", got)
	}
	want["gpt-6.2-sol"] = []pricingServiceTier{fast, ultra}
	if got := pricingServiceTiers(models, end); !reflect.DeepEqual(got, want) {
		t.Fatalf("at promotion end: %+v", got)
	}
}
