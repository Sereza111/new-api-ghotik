package controller

import (
	"bytes"
	"compress/zlib"
	"context"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service"
	"github.com/QuantumNous/new-api/setting"
	"github.com/QuantumNous/new-api/setting/system_setting"
	"github.com/gin-gonic/gin"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

func TestTelegramChannelBonusWebhookRequiresTelegramSecretHeader(t *testing.T) {
	previousEnabled := setting.TelegramChannelBonusEnabled
	previousToken := common.TelegramBotToken
	setting.TelegramChannelBonusEnabled = true
	common.TelegramBotToken = "telegram-test-token"
	t.Cleanup(func() {
		setting.TelegramChannelBonusEnabled = previousEnabled
		common.TelegramBotToken = previousToken
	})

	gin.SetMode(gin.TestMode)
	router := gin.New()
	router.POST("/webhook", TelegramChannelBonusWebhook)

	unauthorized := httptest.NewRecorder()
	request := httptest.NewRequest(http.MethodPost, "/webhook", strings.NewReader(`{}`))
	request.Header.Set("Content-Type", "application/json")
	router.ServeHTTP(unauthorized, request)
	assert.Equal(t, http.StatusUnauthorized, unauthorized.Code)

	authorized := httptest.NewRecorder()
	request = httptest.NewRequest(http.MethodPost, "/webhook", strings.NewReader(`{}`))
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set(
		"X-Telegram-Bot-Api-Secret-Token",
		service.TelegramChannelBonusWebhookSecret(common.TelegramBotToken),
	)
	router.ServeHTTP(authorized, request)
	assert.Equal(t, http.StatusOK, authorized.Code)
}

func TestGetStatusTelegramChannelURL(t *testing.T) {
	enabled, channel := setting.TelegramChannelBonusEnabled, setting.TelegramChannelBonusChannel
	t.Cleanup(func() {
		setting.TelegramChannelBonusEnabled, setting.TelegramChannelBonusChannel = enabled, channel
	})
	for _, tc := range []struct {
		name, channel, want string
		enabled             bool
	}{
		{"public", "t.me/CommunityNews/", "https://t.me/CommunityNews", true},
		{"disabled", "@CommunityNews", "", false},
		{"invalid", "https://example.org/not-telegram", "", true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			setting.TelegramChannelBonusEnabled, setting.TelegramChannelBonusChannel = tc.enabled, tc.channel
			response := httptest.NewRecorder()
			c, _ := gin.CreateTestContext(response)
			c.Request = httptest.NewRequest(http.MethodGet, "/api/status", nil)
			GetStatus(c)
			var payload struct {
				Data map[string]any `json:"data"`
			}
			require.Equal(t, http.StatusOK, response.Code)
			require.NoError(t, common.Unmarshal(response.Body.Bytes(), &payload))
			if tc.want == "" {
				assert.NotContains(t, payload.Data, "telegram_channel_url")
			} else {
				assert.Equal(t, tc.want, payload.Data["telegram_channel_url"])
			}
		})
	}
}

func TestTelegramBonusDeepLink(t *testing.T) {
	db := setupManageUserTestDB(t)
	require.NoError(t, db.AutoMigrate(&model.TelegramChannelBonus{}))
	require.NoError(t, db.Create(&model.User{Username: "linked-member", TelegramId: "123", Status: common.UserStatusEnabled}).Error)
	enabled, channel, address := setting.TelegramChannelBonusEnabled, setting.TelegramChannelBonusChannel, system_setting.ServerAddress
	setting.TelegramChannelBonusChannel, system_setting.ServerAddress = "@CommunityNews", "https://example.test/"
	t.Cleanup(func() {
		setting.TelegramChannelBonusEnabled, setting.TelegramChannelBonusChannel, system_setting.ServerAddress = enabled, channel, address
	})
	client := service.GetHttpClient()
	if client == nil {
		client = http.DefaultClient
	}
	for _, tc := range []struct {
		name, command, method, want string
		from                        int64
		enabled                     bool
	}{
		{"linked", "/start bonus", "sendMessage", "claim_channel_bonus", 123, true},
		{"unlinked", "/start bonus", "sendMessage", "https://example.test/security", 999, true},
		{"disabled", "/start bonus", "sendMessage", "акция сейчас недоступна", 123, false},
		{"main menu", "/start", "sendWidget", "chat_data", 123, true},
	} {
		t.Run(tc.name, func(t *testing.T) {
			setting.TelegramChannelBonusEnabled = tc.enabled
			previousTransport := client.Transport
			t.Cleanup(func() { client.Transport = previousTransport })
			var requests int
			client.Transport = telegramRoundTripFunc(func(req *http.Request) (*http.Response, error) {
				requests++
				assert.True(t, strings.HasSuffix(req.URL.Path, "/"+tc.method))
				body, err := io.ReadAll(req.Body)
				require.NoError(t, err)
				assert.Contains(t, string(body), tc.want)
				if tc.name == "linked" {
					assert.Contains(t, string(body), "https://t.me/CommunityNews")
				}
				return &http.Response{StatusCode: http.StatusOK, Body: io.NopCloser(strings.NewReader(`{"ok":true,"result":{}}`))}, nil
			})
			handleTelegramChannelBonusMessage(t.Context(), &telegramBonusMessage{
				Text: tc.command, From: &telegramBonusUser{Id: tc.from}, Chat: telegramBonusChat{Id: tc.from},
			})
			assert.Equal(t, 1, requests)
		})
	}
}

func TestTelegramMainWidgetHTMLFitsBotAPI104Limits(t *testing.T) {
	previousAmount, previousInviter, previousUnit := setting.TelegramChannelBonusAmountUSD, common.QuotaForInviter, common.QuotaPerUnit
	t.Cleanup(func() {
		setting.TelegramChannelBonusAmountUSD, common.QuotaForInviter, common.QuotaPerUnit = previousAmount, previousInviter, previousUnit
	})
	setting.TelegramChannelBonusAmountUSD, common.QuotaForInviter, common.QuotaPerUnit = 0.75, 625000, 500000
	source, err := telegramMainWidgetHTML(
		"https://new-api.errorclub.club",
		"https://t.me/VL_API",
		"@OAuth_new_api_yozik_bot",
	)
	require.NoError(t, err)
	assert.LessOrEqual(t, len([]byte(source)), 32_768)

	var compressed bytes.Buffer
	writer, err := zlib.NewWriterLevel(&compressed, zlib.BestCompression)
	require.NoError(t, err)
	_, err = writer.Write([]byte(source))
	require.NoError(t, err)
	require.NoError(t, writer.Close())
	assert.LessOrEqual(t, compressed.Len(), 4_096)

	assert.Contains(t, source, "@OAuth_new_api_yozik_bot")
	assert.Contains(t, source, "$0.75 ВАМ + $1.25 ПРИГЛАСИВШЕМУ")
	assert.Contains(t, source, "W.request(action)")
	assert.Contains(t, source, "ask('profile',this)")
	assert.Contains(t, source, "ask('bonus',this)")
	assert.Contains(t, source, "W.openLink(SITE)")
	assert.Contains(t, source, "W.openTelegramLink(CHANNEL)")
	assert.NotContains(t, source, "fetch(")
}

func TestTelegramWidgetQueryUpdateDecoding(t *testing.T) {
	var update telegramBonusUpdate
	require.NoError(t, common.Unmarshal([]byte(`{
		"widget_query": {
			"id": "widget-query-1",
			"from": {"id": 123, "first_name": "Tester"},
			"chat": {"id": 123, "username": "tester"},
			"message_id": 456,
			"data": "bonus"
		}
	}`), &update))
	require.NotNil(t, update.WidgetQuery)
	assert.Equal(t, "widget-query-1", update.WidgetQuery.Id)
	assert.Equal(t, int64(123), update.WidgetQuery.From.Id)
	require.NotNil(t, update.WidgetQuery.Chat)
	assert.Equal(t, int64(123), update.WidgetQuery.Chat.Id)
	assert.Equal(t, 456, update.WidgetQuery.MessageId)
	assert.Equal(t, telegramWidgetBonusAction, update.WidgetQuery.Data)
}

func TestTelegramChannelMemberDepartureUsesUpdateChannel(t *testing.T) {
	update := &telegramBonusChatMemberUpdated{
		Date:          time.Unix(1_800_000_000, 0).Unix(),
		Chat:          telegramBonusChat{Username: "VL_API"},
		OldChatMember: telegramBonusChatMember{Status: "member", User: telegramBonusUser{Id: 12345}},
		NewChatMember: telegramBonusChatMember{Status: "left", User: telegramBonusUser{Id: 12345}},
	}

	telegramID, eventTime, channel, ok := telegramChannelMemberDeparture(update)
	require.True(t, ok)
	assert.Equal(t, int64(12345), telegramID)
	assert.Equal(t, time.Unix(1_800_000_000, 0), eventTime)
	assert.Equal(t, "@VL_API", channel)

	update.Chat.Username = "OTHER_CHANNEL"
	_, _, channel, ok = telegramChannelMemberDeparture(update)
	require.True(t, ok)
	assert.Equal(t, "@OTHER_CHANNEL", channel)
}

func TestTelegramChannelMemberDepartureIgnoresNonDepartureChanges(t *testing.T) {
	update := &telegramBonusChatMemberUpdated{
		Date:          time.Unix(1_800_000_000, 0).Unix(),
		Chat:          telegramBonusChat{Username: "VL_API"},
		OldChatMember: telegramBonusChatMember{Status: "member", User: telegramBonusUser{Id: 12345}},
		NewChatMember: telegramBonusChatMember{Status: "administrator", User: telegramBonusUser{Id: 12345}},
	}

	_, _, _, ok := telegramChannelMemberDeparture(update)
	assert.False(t, ok)
}

func TestTelegramBonusStatusShowsRetentionState(t *testing.T) {
	now := time.Unix(1_800_000_000, 0)

	assert.Equal(t, "доступен после подписки", telegramBonusStatus(nil, now))
	assert.Equal(t, "отозван", telegramBonusStatus(&model.TelegramChannelBonus{
		CreatedAt: now.Add(-time.Hour).Unix(),
		RevokedAt: now.Unix(),
	}, now))
	assert.Equal(t, "закреплён", telegramBonusStatus(&model.TelegramChannelBonus{
		CreatedAt: now.Add(-telegramBonusRevocationWindow).Unix(),
	}, now))
	assert.Equal(t, "в ожидании · осталось 2 дн.", telegramBonusStatus(&model.TelegramChannelBonus{
		CreatedAt: now.Add(-28*24*time.Hour - time.Hour).Unix(),
	}, now))
}

func TestProcessTelegramReferralMaturityCandidates(t *testing.T) {
	candidates := []model.TelegramPromotionCandidate{
		{BonusId: 1, TelegramId: "101", Channel: "@VL_API"},
		{BonusId: 2, TelegramId: "102", Channel: "@VL_API"},
		{BonusId: 3, TelegramId: "103", Channel: "@VL_API"},
		{BonusId: 4, TelegramId: "invalid", Channel: "@VL_API"},
	}
	settled := make([]int, 0)
	revoked := make(map[int]string)
	summary, err := processTelegramReferralMaturityCandidates(
		context.Background(),
		1_800_000_000,
		candidates,
		func(_ context.Context, _ string, telegramID int64) (bool, error) {
			switch telegramID {
			case 101:
				return true, nil
			case 102:
				return false, nil
			default:
				return false, errors.New("Telegram unavailable")
			}
		},
		func(bonusID int, _ int64) (*model.TelegramPromotionSettlement, bool, error) {
			settled = append(settled, bonusID)
			return &model.TelegramPromotionSettlement{}, true, nil
		},
		func(bonusID int, _ int64, reason string) (bool, error) {
			revoked[bonusID] = reason
			return true, nil
		},
	)
	require.ErrorContains(t, err, "Telegram unavailable")
	assert.Equal(t, telegramReferralMaturitySummary{Checked: 4, Settled: 1, Revoked: 2, Retried: 1}, summary)
	assert.Equal(t, []int{1}, settled)
	assert.Equal(t, map[int]string{2: "not_subscribed_at_maturity", 4: "invalid_telegram_id"}, revoked)
	assert.NotContains(t, settled, 3)
	assert.NotContains(t, revoked, 3)
}
