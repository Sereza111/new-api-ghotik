package router

import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/i18n"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/pkg/jsplugin"
	"github.com/QuantumNous/new-api/plugins"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/QuantumNous/new-api/setting/operation_setting"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestListModelsSupportsOpenAIAndGeminiAuthentication(t *testing.T) {
	setupRelayRouterTestDB(t)

	user := model.User{
		Username: "models-user",
		Status:   common.UserStatusEnabled,
		Group:    "default",
		Quota:    100,
	}
	require.NoError(t, model.DB.Create(&user).Error)
	require.NoError(t, model.DB.Create(&model.Token{
		UserId:         user.Id,
		Key:            "modelstestkey",
		Status:         common.TokenStatusEnabled,
		ExpiredTime:    -1,
		UnlimitedQuota: true,
	}).Error)

	engine := gin.New()
	SetRelayRouter(engine)

	tests := []struct {
		name           string
		path           string
		headerName     string
		expectedObject string
		expectedField  string
	}{
		{
			name:           "OpenAI bearer token",
			path:           "/v1/models",
			headerName:     "Authorization",
			expectedObject: "list",
			expectedField:  "data",
		},
		{
			name:          "Gemini API key header",
			path:          "/v1/models",
			headerName:    "x-goog-api-key",
			expectedField: "models",
		},
		{
			name:          "Gemini API key query",
			path:          "/v1/models?key=modelstestkey",
			expectedField: "models",
		},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			recorder := httptest.NewRecorder()
			request := httptest.NewRequest(http.MethodGet, test.path, nil)
			if test.headerName != "" {
				value := "modelstestkey"
				if test.headerName == "Authorization" {
					value = "Bearer " + value
				}
				request.Header.Set(test.headerName, value)
			}

			engine.ServeHTTP(recorder, request)

			require.Equal(t, http.StatusOK, recorder.Code)
			var payload map[string]any
			require.NoError(t, common.Unmarshal(recorder.Body.Bytes(), &payload))
			assert.Contains(t, payload, test.expectedField)
			assert.NotContains(t, payload, "error")
			if test.expectedObject != "" {
				assert.Equal(t, test.expectedObject, payload["object"])
			}
		})
	}
}

func TestCodexModelCatalog(t *testing.T) {
	setupRelayRouterTestDB(t)
	require.NoError(t, i18n.Init())
	oldSelfUse := operation_setting.SelfUseModeEnabled
	operation_setting.SelfUseModeEnabled = true
	t.Cleanup(func() { operation_setting.SelfUseModeEnabled = oldSelfUse })
	user := model.User{Username: "catalog-user", Status: common.UserStatusEnabled, Group: "default", Quota: 100}
	require.NoError(t, model.DB.Create(&user).Error)
	require.NoError(t, model.DB.Create(&[]model.Token{
		{UserId: user.Id, Key: "catalogall", Status: common.TokenStatusEnabled, UnlimitedQuota: true, ExpiredTime: -1},
		{UserId: user.Id, Key: "cataloglimited", Status: common.TokenStatusEnabled, UnlimitedQuota: true, ExpiredTime: -1,
			ModelLimitsEnabled: true, ModelLimits: "gpt-6.2-sol,gpt-6.2-astra"},
		{UserId: user.Id, Key: "catalogexpired", Status: common.TokenStatusEnabled, UnlimitedQuota: true, ExpiredTime: 1},
	}).Error)
	require.NoError(t, model.DB.Create(&[]model.Ability{
		{Group: "default", Model: "gpt-6.2-sol", ChannelId: 1, Enabled: true},
		{Group: "default", Model: "gpt-6.3-astra", ChannelId: 1, Enabled: true},
		{Group: "default", Model: "gpt-6-sol", ChannelId: 1, Enabled: true},
		{Group: "default", Model: "gpt-6-luna", ChannelId: 1, Enabled: true},
		{Group: "default", Model: "gpt-image-2", ChannelId: 1, Enabled: true},
		{Group: "vip", Model: "gpt-6.2-astra", ChannelId: 2, Enabled: true},
	}).Error)
	engine := gin.New()
	SetRelayRouter(engine)
	SetTaskPluginProtocolRouter(engine)
	fetch := func(key, query string) *httptest.ResponseRecorder {
		w := httptest.NewRecorder()
		r := httptest.NewRequest(http.MethodGet, "/v1/codex/models"+query, nil)
		if key != "" {
			r.Header.Set("Authorization", "Bearer "+key)
		}
		engine.ServeHTTP(w, r)
		return w
	}
	for _, key := range []string{"", "cataloginvalid", "catalogexpired"} {
		assert.Equal(t, http.StatusUnauthorized, fetch(key, "?key=catalogall").Code)
	}
	assert.Equal(t, http.StatusBadRequest, fetch("catalogall", "?client_version=bad").Code)
	// Direct use of an alias must not grant access to a model hidden from
	// the catalog. Check the real plugin dispatch and compaction routes.
	for _, path := range []string{"/v1/responses", "/v1/responses/compact"} {
		w := httptest.NewRecorder()
		r := httptest.NewRequest(http.MethodPost, path, strings.NewReader(`{"model":"gpt-6.3-astra-vl-fast-x2","input":"test"}`))
		r.Header.Set("Authorization", "Bearer cataloglimited")
		r.Header.Set("Content-Type", "application/json")
		engine.ServeHTTP(w, r)
		assert.Equal(t, http.StatusForbidden, w.Code, path)
		assert.Contains(t, w.Body.String(), "gpt-6.3-astra")
		assert.NotContains(t, w.Body.String(), "-vl-fast")
	}
	for _, tc := range []struct {
		key, query string
		want       []string
	}{
		{"catalogall", "?client_version=0.180.0", []string{"gpt-6.3-astra", "gpt-6.2-sol", "gpt-6-sol", "gpt-6-luna"}},
		{"cataloglimited", "", []string{"gpt-6.2-sol"}},
		{"catalogall", "?client_version=0.166.0", []string{"gpt-6.2-sol", "gpt-6-sol", "gpt-6-luna"}},
		{"cataloglimited", "?client_version=0.155.0", []string{}},
	} {
		w := fetch(tc.key, tc.query)
		require.Equal(t, http.StatusOK, w.Code)
		assert.Contains(t, w.Header().Get("Cache-Control"), "no-store")
		assert.Contains(t, w.Header().Values("Vary"), "Authorization")
		var payload struct {
			Models []struct {
				Slug       string   `json:"slug"`
				Label      string   `json:"display_name"`
				Priority   int      `json:"priority"`
				Additional []string `json:"additional_speed_tiers"`
				Default    any      `json:"default_service_tier"`
				Tiers      []struct {
					ID string `json:"id"`
				} `json:"service_tiers"`
				Reasons  []any          `json:"supported_reasoning_levels"`
				Messages map[string]any `json:"model_messages"`
			} `json:"models"`
		}
		require.NoError(t, common.Unmarshal(w.Body.Bytes(), &payload))
		require.NotNil(t, payload.Models)
		var shortcuts []string
		got := make([]string, 0, len(payload.Models))
		ultra := relaycommon.UltraFastRate("gpt-6.2-sol", time.Now())
		var expected []string
		for _, base := range tc.want {
			expected = append(expected, base+"-vl-fast-x2")
			if base == "gpt-6.2-sol" {
				expected = append(expected, fmt.Sprintf("%s-vl-ultrafast-x%d", base, ultra))
			}
		}
		for _, m := range payload.Models {
			assert.Nil(t, m.Default, m.Slug)
			assert.NotEmpty(t, m.Reasons, m.Slug)
			assert.NotEmpty(t, m.Messages, m.Slug)
			if strings.Contains(m.Slug, "-vl-") {
				shortcuts = append(shortcuts, m.Slug)
				assert.Empty(t, m.Tiers)
				assert.Empty(t, m.Additional)
				assert.Greater(t, m.Priority, 11)
				if strings.Contains(m.Slug, "-ultrafast-") {
					assert.Equal(t, fmt.Sprintf("6.2 Sol · ⚡ UltraFast ×%d", ultra), m.Label)
				} else {
					assert.Contains(t, m.Label, " · ⚡ Fast ×2")
				}
				continue
			}
			assert.Empty(t, shortcuts, "a shortcut must never precede a standard model")
			got = append(got, m.Slug)
			var tiers []string
			for _, tier := range m.Tiers {
				tiers = append(tiers, tier.ID)
			}
			if m.Slug == "gpt-6.2-sol" {
				assert.Equal(t, []string{"priority", "ultrafast"}, tiers)
			} else {
				assert.Equal(t, []string{"priority"}, tiers)
			}
		}
		assert.Equal(t, tc.want, got)
		assert.Equal(t, expected, shortcuts)
	}
}

func TestGeminiRelayHandsLongRunningPredictionToPluginRoute(t *testing.T) {
	setupRelayRouterTestDB(t)
	require.NoError(t, i18n.Init())
	user := model.User{Username: "veo-user", Status: common.UserStatusEnabled, Group: "default", Quota: 100}
	require.NoError(t, model.DB.Create(&user).Error)
	require.NoError(t, model.DB.Create(&model.Token{UserId: user.Id, Key: "veotestkey", Status: common.TokenStatusEnabled, ExpiredTime: -1, UnlimitedQuota: true}).Error)

	engine := gin.New()
	SetRelayRouter(engine)
	source, err := plugins.Source("google")
	require.NoError(t, err)
	registry := jsplugin.NewRegistry()
	_, err = registry.RegisterFactory(source, jsplugin.Options{Key: "google"})
	require.NoError(t, err)
	// The plugin route authenticates as in production, then names itself.
	handlers := func(generation *jsplugin.RoutingGeneration, group jsplugin.RouteGroup) []gin.HandlerFunc {
		production := productionPluginRouteHandlers(generation, group)
		return []gin.HandlerFunc{production[0], production[1], production[2], func(c *gin.Context) {
			c.String(http.StatusOK, "plugin %s for user %d", group.Bindings[0].Plugin.Meta.Key, c.GetInt("id"))
		}}
	}
	require.NoError(t, registry.SetGenerationPreparer(newPluginGenerationBuilder(engine.Routes(), nil, handlers).prepare))
	require.Empty(t, registry.RoutingErrors())
	previousRegistry := defaultPluginDispatcher.registry
	defaultPluginDispatcher.registry = registry
	t.Cleanup(func() { defaultPluginDispatcher.registry = previousRegistry })
	engine.NoRoute(defaultPluginDispatcher.dispatch)

	for _, testCase := range []struct {
		method   string
		path     string
		toPlugin bool
	}{
		{method: http.MethodPost, path: "/v1beta/models/veo-3.1-generate-preview:predictLongRunning", toPlugin: true},
		{method: http.MethodGet, path: "/v1beta/models/veo-3.1-generate-preview/operations/task_sample", toPlugin: true},
		{method: http.MethodPost, path: "/v1beta/models/gemini-2.5-flash:generateContent"},
	} {
		t.Run(testCase.path, func(t *testing.T) {
			request := httptest.NewRequest(testCase.method, testCase.path, strings.NewReader(`{}`))
			request.Header.Set("x-goog-api-key", "veotestkey")
			recorder := httptest.NewRecorder()
			engine.ServeHTTP(recorder, request)

			if testCase.toPlugin {
				assert.Equal(t, fmt.Sprintf("plugin google for user %d", user.Id), recorder.Body.String())
				return
			}
			// The relay looks for a Gemini channel serving the model; there is none.
			assert.Equal(t, http.StatusServiceUnavailable, recorder.Code)
			assert.Contains(t, recorder.Body.String(), `"code":"model_not_found"`)
		})
	}
}

func setupRelayRouterTestDB(t *testing.T) {
	t.Helper()

	gin.SetMode(gin.TestMode)
	originalIsMasterNode := common.IsMasterNode
	originalRedisEnabled := common.RedisEnabled
	originalSQLitePath := common.SQLitePath
	originalMainDatabaseType := common.MainDatabaseType()
	originalLogDatabaseType := common.LogDatabaseType()
	originalSQLDSN, hadSQLDSN := os.LookupEnv("SQL_DSN")

	common.IsMasterNode = false
	common.RedisEnabled = false
	common.SQLitePath = fmt.Sprintf("file:%s?mode=memory&cache=shared", strings.ReplaceAll(t.Name(), "/", "_"))
	common.SetDatabaseTypes(common.DatabaseTypeSQLite, common.DatabaseTypeSQLite)
	require.NoError(t, os.Setenv("SQL_DSN", "local"))
	require.NoError(t, model.InitDB())
	model.LOG_DB = model.DB
	require.NoError(t, model.DB.AutoMigrate(&model.User{}, &model.Token{}, &model.Ability{}))

	t.Cleanup(func() {
		if sqlDB, err := model.DB.DB(); err == nil {
			_ = sqlDB.Close()
		}
		common.IsMasterNode = originalIsMasterNode
		common.RedisEnabled = originalRedisEnabled
		common.SQLitePath = originalSQLitePath
		common.SetDatabaseTypes(originalMainDatabaseType, originalLogDatabaseType)
		if hadSQLDSN {
			require.NoError(t, os.Setenv("SQL_DSN", originalSQLDSN))
		} else {
			require.NoError(t, os.Unsetenv("SQL_DSN"))
		}
	})
}
