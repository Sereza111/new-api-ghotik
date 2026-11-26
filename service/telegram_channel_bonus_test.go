package service

import (
	"context"
	"io"
	"net/http"
	"strings"
	"testing"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/setting"
	"github.com/QuantumNous/new-api/setting/system_setting"
	"github.com/stretchr/testify/assert"
	"github.com/stretchr/testify/require"
)

type telegramRoundTripFunc func(*http.Request) (*http.Response, error)

func (f telegramRoundTripFunc) RoundTrip(request *http.Request) (*http.Response, error) {
	return f(request)
}

func TestNormalizeTelegramChannelAcceptsPublicUsernameForms(t *testing.T) {
	tests := []string{"@VL_API", "VL_API", "https://t.me/VL_API/"}
	for _, input := range tests {
		chatId, publicURL, err := NormalizeTelegramChannel(input)
		require.NoError(t, err)
		assert.Equal(t, "@VL_API", chatId)
		assert.Equal(t, "https://t.me/VL_API", publicURL)
	}
	_, _, err := NormalizeTelegramChannel("https://example.com/channel")
	assert.Error(t, err)
}

func TestTelegramChannelMemberStatusIsActive(t *testing.T) {
	tests := []struct {
		status   string
		isMember bool
		want     bool
	}{
		{status: "creator", want: true},
		{status: "administrator", want: true},
		{status: "member", want: true},
		{status: "restricted", isMember: true, want: true},
		{status: "restricted", isMember: false, want: false},
		{status: "left", want: false},
		{status: "kicked", want: false},
	}
	for _, test := range tests {
		assert.Equal(t, test.want, TelegramChannelMemberStatusIsActive(test.status, test.isMember))
	}
}

func TestConfigureTelegramChannelBonusWebhookPublishesBotProfileAndWebAppMenu(t *testing.T) {
	previousHTTPClient := httpClient
	previousToken := common.TelegramBotToken
	previousOAuthEnabled := common.TelegramOAuthEnabled
	previousBonusEnabled := setting.TelegramChannelBonusEnabled
	previousChannel := setting.TelegramChannelBonusChannel
	previousServerAddress := system_setting.ServerAddress
	t.Cleanup(func() {
		httpClient = previousHTTPClient
		common.TelegramBotToken = previousToken
		common.TelegramOAuthEnabled = previousOAuthEnabled
		setting.TelegramChannelBonusEnabled = previousBonusEnabled
		setting.TelegramChannelBonusChannel = previousChannel
		system_setting.ServerAddress = previousServerAddress
	})

	common.TelegramBotToken = "telegram-test-token"
	common.TelegramOAuthEnabled = true
	setting.TelegramChannelBonusEnabled = true
	setting.TelegramChannelBonusChannel = "@VL_API"
	system_setting.ServerAddress = "https://new-api.example.com/"

	requests := make(map[string]map[string]any)
	methods := make([]string, 0, 7)
	httpClient = &http.Client{Transport: telegramRoundTripFunc(func(request *http.Request) (*http.Response, error) {
		method := strings.TrimPrefix(request.URL.Path, "/bottelegram-test-token/")
		var payload map[string]any
		require.NoError(t, common.DecodeJson(request.Body, &payload))
		requests[method] = payload
		methods = append(methods, method)
		return &http.Response{
			StatusCode: http.StatusOK,
			Header:     make(http.Header),
			Body:       io.NopCloser(strings.NewReader(`{"ok":true,"result":true}`)),
			Request:    request,
		}, nil
	})}

	require.NoError(t, ConfigureTelegramChannelBonusWebhook(context.Background()))
	require.NotEmpty(t, methods)
	assert.Equal(t, "setWebhook", methods[0])

	assert.Equal(t, "VL API", requests["setMyName"]["name"])
	assert.Equal(t, "Баланс, API-ключи и реферальные бонусы VL API.", requests["setMyShortDescription"]["short_description"])
	assert.Contains(t, requests["setMyDescription"]["description"], "@VL_API")

	menuButton, ok := requests["setChatMenuButton"]["menu_button"].(map[string]any)
	require.True(t, ok)
	assert.Equal(t, "web_app", menuButton["type"])
	assert.Equal(t, "Открыть VL API", menuButton["text"])
	webApp, ok := menuButton["web_app"].(map[string]any)
	require.True(t, ok)
	assert.Equal(t, "https://new-api.example.com", webApp["url"])

	assert.NotEmpty(t, requests["setMyCommands"]["commands"])
	assert.Equal(t, "https://new-api.example.com/api/telegram/channel-bonus/webhook", requests["setWebhook"]["url"])
	assert.ElementsMatch(t, []any{"message", "callback_query", "widget_query", "chat_member"}, requests["setWebhook"]["allowed_updates"])
}

func TestTelegramWidgetMethodsUseBotAPI104Payloads(t *testing.T) {
	previousHTTPClient := httpClient
	previousToken := common.TelegramBotToken
	t.Cleanup(func() {
		httpClient = previousHTTPClient
		common.TelegramBotToken = previousToken
	})
	common.TelegramBotToken = "telegram-test-token"

	requests := make(map[string]map[string]any)
	httpClient = &http.Client{Transport: telegramRoundTripFunc(func(request *http.Request) (*http.Response, error) {
		method := strings.TrimPrefix(request.URL.Path, "/bottelegram-test-token/")
		var payload map[string]any
		require.NoError(t, common.DecodeJson(request.Body, &payload))
		requests[method] = payload
		return &http.Response{
			StatusCode: http.StatusOK,
			Header:     make(http.Header),
			Body:       io.NopCloser(strings.NewReader(`{"ok":true,"result":true}`)),
			Request:    request,
		}, nil
	})}

	html := `<h2>VL API</h2><button onclick="TelegramWidget.request('bonus')">Проверить</button>`
	state := `{"balance":"$4.00"}`
	require.NoError(t, TelegramSendWidget(context.Background(), 123, html, "VL API", state, 420))
	require.NoError(t, TelegramAnswerWidgetQuery(context.Background(), "query-1", state))
	require.NoError(t, TelegramEditMessageWidgetData(context.Background(), 123, 456, state))

	assert.Equal(t, float64(123), requests["sendWidget"]["chat_id"])
	assert.Equal(t, html, requests["sendWidget"]["html"])
	assert.Equal(t, "VL API", requests["sendWidget"]["caption"])
	assert.Equal(t, "HTML", requests["sendWidget"]["parse_mode"])
	assert.Equal(t, state, requests["sendWidget"]["chat_data"])
	assert.Equal(t, float64(420), requests["sendWidget"]["height"])
	assert.Equal(t, true, requests["sendWidget"]["allow_queries"])
	assert.Equal(t, "query-1", requests["answerWidgetQuery"]["widget_query_id"])
	assert.Equal(t, state, requests["answerWidgetQuery"]["data"])
	assert.Equal(t, float64(456), requests["editMessageWidgetData"]["message_id"])
	assert.Equal(t, state, requests["editMessageWidgetData"]["chat_data"])

	assert.Error(t, TelegramSendWidget(context.Background(), 123, strings.Repeat("x", telegramWidgetMaxHTMLBytes+1), "", "", 0))
	assert.Error(t, TelegramAnswerWidgetQuery(context.Background(), "query-2", strings.Repeat("x", telegramWidgetMaxDataBytes+1)))
}
