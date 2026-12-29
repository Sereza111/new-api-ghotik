package controller

import (
	"bytes"
	"errors"
	"fmt"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/require"
	"gorm.io/gorm"
)

func TestPromoRoutes(t *testing.T) {
	withRedemptionDB(t, func(t *testing.T, db, logDB *gorm.DB, admin model.User, token string) {
		settings := operation_setting.GetPaymentSetting()
		prev := *settings
		t.Cleanup(func() { *settings = prev })
		settings.ComplianceTermsVersion = operation_setting.CurrentComplianceTermsVersion
		settings.ComplianceConfirmed = false
		r := gin.New()
		r.Use(middleware.RequestId())
		const route = "/api/redemption/promos"
		r.GET(route, middleware.AdminAuth(), GetPromoCodes)
		r.POST(route, middleware.AdminAuth(), AddPromoCode)
		r.PUT(route+"/:id", middleware.AdminAuth(), SetPromoCodeActive)
		user := model.User{Username: "new-user", AffCode: "new1", Status: common.UserStatusEnabled, Role: common.RoleCommonUser}
		require.NoError(t, db.Create(&user).Error)
		r.POST("/api/user/topup", func(c *gin.Context) { c.Set("id", user.Id) }, TopUp)
		call := func(method, path, auth, body string, success bool) string {
			t.Helper()
			q := httptest.NewRequest(method, path, bytes.NewBufferString(body))
			q.Header.Set("Content-Type", "application/json")
			if auth != "" {
				q.Header.Set("Authorization", "Bearer "+auth)
			}
			w := httptest.NewRecorder()
			r.ServeHTTP(w, q)
			var result struct {
				Success bool `json:"success"`
			}
			require.NoError(t, common.Unmarshal(w.Body.Bytes(), &result))
			require.Equal(t, success, result.Success, "%s %s returned %d %s", method, path, w.Code, w.Body.String())
			if success {
				require.Equal(t, http.StatusOK, w.Code)
			}
			return w.Body.String()
		}
		now := common.GetTimestamp()
		body := fmt.Sprintf(`{"code":" KuRsK ","quota":250000,"max_claims":1000,"max_account_age_days":7,"expired_time":%d,"created_by":999,"claimed_count":999,"active":false}`, now+3600)
		call("POST", route, token, body, false)
		settings.ComplianceConfirmed = true
		call("POST", route, "", body, false)
		reader := model.AccessTokenPrefix + common.GetUUID()
		pat := model.UserAccessToken{Name: "readonly", TokenHash: model.AccessTokenFingerprint(reader), TokenHint: model.AccessTokenHint(reader), ExpiresAt: now + 3600}
		require.NoError(t, pat.SetScopes([]string{"redemption:read"}))
		require.NoError(t, model.CreateUserAccessToken(admin.Id, &pat, 20))
		call("POST", route, reader, body, false)
		call("POST", route, token, body, true)
		call("POST", route, token, body, false)
		require.Contains(t, call("GET", route, reader, "", true), `"code":"kursk"`)
		var p model.PromoCode
		require.NoError(t, db.First(&p).Error)
		require.Equal(t, admin.Id, p.CreatedBy)
		require.True(t, p.Active)
		require.Zero(t, p.ClaimedCount)
		require.Equal(t, 1000, p.MaxClaims)
		path := fmt.Sprintf("%s/%d", route, p.Id)
		call("PUT", path, token, `{}`, false)
		call("PUT", path, reader, `{"active":false}`, false)
		call("PUT", path, token, `{"active":false}`, true)
		call("POST", "/api/user/topup", "", `{"key":"kursk"}`, false)
		settings.ComplianceConfirmed = false
		call("PUT", path, token, `{"active":true}`, false)
		settings.ComplianceConfirmed = true
		call("PUT", path, token, `{"active":true,"quota":99}`, true)
		settings.ComplianceConfirmed = false
		call("POST", "/api/user/topup", "", `{"key":"kursk"}`, false)
		settings.ComplianceConfirmed = true
		require.Contains(t, call("POST", "/api/user/topup", "", `{"key":" KURSK "}`, true), `"data":250000`)
		call("POST", "/api/user/topup", "", `{"key":"kursk"}`, false)
		require.NoError(t, db.First(&user, user.Id).Error)
		require.Equal(t, 250000, user.Quota)
		require.NoError(t, db.First(&p, p.Id).Error)
		require.Equal(t, 1, p.ClaimedCount)
		var actions []string
		require.NoError(t, logDB.Model(&model.AuditLog{}).Where("category = ? AND success = ?", model.AuditCategoryOperation, true).Order("id").Pluck("action", &actions).Error)
		require.Equal(t, []string{"redemption.promo_create", "redemption.promo_pause", "redemption.promo_resume"}, actions)
	})
}

func TestPromoClaimTransaction(t *testing.T) {
	withRedemptionDB(t, func(t *testing.T, db, logDB *gorm.DB, admin model.User, _ string) {
		if db.Dialector.Name() != "sqlite" {
			pool, err := db.DB()
			require.NoError(t, err)
			pool.SetMaxOpenConns(10)
		}
		now := common.GetTimestamp()
		example := model.PromoCode{Code: "kursk", Quota: 250000, MaxClaims: 2, CreatedBy: admin.Id, MaxAccountAgeDays: 7, ExpiredTime: now + 3600}
		p, err := model.CreatePromoCode(example)
		require.NoError(t, err)
		users := make([]model.User, 16)
		for i := range users {
			users[i] = model.User{Username: fmt.Sprintf("signup_%d", i), AffCode: fmt.Sprintf("n%d", i), CreatedAt: now - 60, Quota: 100, Status: common.UserStatusEnabled, InviterId: admin.Id}
		}
		users[0].CreatedAt = now - 7*86400 - 1
		users[1].CreatedAt = now + 600
		users[2].Quota = common.MaxWalletQuota
		users[3].Status = common.UserStatusDisabled
		require.NoError(t, db.Create(&users).Error)
		for _, u := range users[:4] {
			_, err := model.Redeem("kursk", u.Id)
			require.Error(t, err)
		}
		verify := func(total int) {
			t.Helper()
			var reloaded model.PromoCode
			require.NoError(t, db.First(&reloaded, p.Id).Error)
			require.Equal(t, total, reloaded.ClaimedCount)
			var claims []model.PromoClaim
			require.NoError(t, db.Find(&claims).Error)
			require.Len(t, claims, total)
			var logs []model.Log
			require.NoError(t, logDB.Where("type = ?", model.LogTypeTopup).Find(&logs).Error)
			require.Len(t, logs, total)
			var updated []model.User
			require.NoError(t, db.Order("id").Find(&updated).Error)
			require.Len(t, updated, len(users)+1)
			require.Zero(t, updated[0].AffQuota)
			paid := 0
			for i, u := range users {
				diff := updated[i+1].Quota - u.Quota
				if diff != 0 {
					require.GreaterOrEqual(t, i, 4)
					require.Equal(t, p.Quota, diff)
					paid++
				}
			}
			require.Equal(t, total, paid)
		}
		verify(0)
		compete := func(same bool) {
			t.Helper()
			results := make(chan int, 12)
			start := make(chan struct{})
			for i := range 12 {
				id := users[4+i].Id
				if same {
					id = users[4].Id
				}
				go func() { <-start; q, _ := model.Redeem("KuRsK", id); results <- q }()
			}
			close(start)
			total := 0
			for range 12 {
				total += <-results
			}
			require.Equal(t, p.Quota, total)
		}
		compete(true)
		verify(1)
		require.NoError(t, model.SetPromoCodeActive(p.Id, false))
		require.NoError(t, model.SetPromoCodeActive(p.Id, true))
		_, err = model.Redeem("kursk", users[4].Id)
		require.Error(t, err)
		compete(false)
		verify(2)
		require.NoError(t, model.SetPromoCodeActive(p.Id, false))
		require.Error(t, model.SetPromoCodeActive(p.Id, true))
		example.Code = "old-sale"
		expired, err := model.CreatePromoCode(example)
		require.NoError(t, err)
		require.NoError(t, db.Model(expired).Update("expired_time", now-1).Error)
		_, err = model.Redeem(example.Code, admin.Id)
		require.Error(t, err)
		verify(2)
	})
}

func TestRedemptionIssuanceAndCompatibility(t *testing.T) {
	withRedemptionDB(t, func(t *testing.T, db, _ *gorm.DB, admin model.User, _ string) {
		legacy := model.Redemption{UserId: admin.Id, Key: "aBC", Quota: 50, Name: "imported"}
		require.NoError(t, legacy.Insert())
		_, err := model.CreatePromoCode(model.PromoCode{Code: "abc", Quota: 10, MaxClaims: 5, CreatedBy: admin.Id, MaxAccountAgeDays: 1, ExpiredTime: common.GetTimestamp() + 5000})
		require.Error(t, err)
		q, err := model.Redeem(legacy.Key, admin.Id)
		require.NoError(t, err)
		require.Equal(t, 50, q)
		for _, n := range []int{0, -1, 1001} {
			_, err := model.CreateRedemptionBatch(admin.Id, "invalid", 50, 0, n)
			require.Error(t, err)
		}
		keys, err := model.CreateRedemptionBatch(admin.Id, "max", 50, 0, 1000)
		require.NoError(t, err)
		require.Len(t, keys, 1000)
		require.Len(t, strings.TrimSpace(keys[0]), 32)
		q, err = model.Redeem(keys[0], admin.Id)
		require.NoError(t, err)
		require.Equal(t, 50, q)
		_, err = model.Redeem(keys[0], admin.Id)
		require.Error(t, err)
		attempts := 0
		require.NoError(t, db.Callback().Create().Before("gorm:create").Register("test:second_batch", func(tx *gorm.DB) {
			attempts++
			if attempts == 2 {
				tx.AddError(errors.New("simulated batch failure"))
			}
		}))
		keys, err = model.CreateRedemptionBatch(admin.Id, "rollback", 50, 0, 200)
		require.Error(t, err)
		require.Empty(t, keys)
		require.Equal(t, 2, attempts)
		var count int64
		require.NoError(t, db.Model(&model.Redemption{}).Count(&count).Error)
		require.EqualValues(t, 1001, count)
	})
}
