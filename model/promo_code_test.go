package model

import (
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/stretchr/testify/require"
)

func TestPromoEligibilityBoundaries(t *testing.T) {
	const now int64 = 1800000000
	p := PromoCode{Active: true, MaxAccountAgeDays: 7, ExpiredTime: now}
	require.True(t, p.eligible(now, now))
	require.True(t, p.eligible(now-7*86400, now))
	require.False(t, p.eligible(now-7*86400-1, now))
	require.False(t, p.eligible(now+1, now))
	require.False(t, p.eligible(0, now))
	require.False(t, p.eligible(now, now+1))
	p.Active = false
	require.False(t, p.eligible(now, now))
}

func TestPromoValidation(t *testing.T) {
	now := common.GetTimestamp()
	valid := PromoCode{CreatedBy: 1, Code: "kursk", Quota: 250000, MaxClaims: 1000, MaxAccountAgeDays: 7, ExpiredTime: now + 3600}
	for _, mutate := range []func(*PromoCode){
		func(p *PromoCode) { p.Code = "kk" }, func(p *PromoCode) { p.Code = "курск" },
		func(p *PromoCode) { p.Code = "a b" }, func(p *PromoCode) { p.Code = "-kursk" },
		func(p *PromoCode) { p.Code = "1234567890123456789012345" },
		func(p *PromoCode) { p.Quota = 0 }, func(p *PromoCode) { p.Quota = common.MaxWalletQuota },
		func(p *PromoCode) { p.MaxClaims = 0 }, func(p *PromoCode) { p.MaxClaims = 1000001 },
		func(p *PromoCode) { p.MaxAccountAgeDays = 0 }, func(p *PromoCode) { p.MaxAccountAgeDays = 366 },
		func(p *PromoCode) { p.ExpiredTime = now }, func(p *PromoCode) { p.CreatedBy = 0 },
	} {
		p := valid
		mutate(&p)
		_, err := CreatePromoCode(p)
		var validation *common.Message
		require.ErrorAs(t, err, &validation)
	}
}
