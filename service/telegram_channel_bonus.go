package service

import (
	"bytes"
	"compress/zlib"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"regexp"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/setting"
	"github.com/QuantumNous/new-api/setting/system_setting"
)

const telegramBotAPIBaseURL = "https://api.telegram.org"

const (
	telegramWidgetMaxHTMLBytes       = 32_768
	telegramWidgetMaxCompressedBytes = 4_096
	telegramWidgetMaxDataBytes       = 1_024
)

var telegramChannelUsernamePattern = regexp.MustCompile(`^[A-Za-z][A-Za-z0-9_]{4,31}$`)

type TelegramInlineButton struct {
	Text         string              `json:"text"`
	URL          string              `json:"url,omitempty"`
	CallbackData string              `json:"callback_data,omitempty"`
	WebApp       *TelegramWebAppInfo `json:"web_app,omitempty"`
}

type TelegramWebAppInfo struct {
	URL string `json:"url"`
}

type telegramInlineKeyboard struct {
	InlineKeyboard [][]TelegramInlineButton `json:"inline_keyboard"`
}

type telegramAPIResponse[T any] struct {
	OK          bool   `json:"ok"`
	Description string `json:"description"`
	Result      T      `json:"result"`
}

type telegramChatMember struct {
	Status   string `json:"status"`
	IsMember bool   `json:"is_member"`
}

type telegramBotCommand struct {
	Command     string `json:"command"`
	Description string `json:"description"`
}

func NormalizeTelegramChannel(raw string) (string, string, error) {
	trimmed := strings.TrimSpace(raw)
	trimmed = strings.TrimSuffix(trimmed, "/")
	for _, prefix := range []string{"https://t.me/", "http://t.me/", "t.me/"} {
		if strings.HasPrefix(strings.ToLower(trimmed), prefix) {
			trimmed = trimmed[len(prefix):]
			break
		}
	}
	username := strings.TrimPrefix(trimmed, "@")
	if !telegramChannelUsernamePattern.MatchString(username) {
		return "", "", errors.New("invalid public Telegram channel username")
	}
	return "@" + username, "https://t.me/" + username, nil
}

func TelegramChannelBonusWebhookSecret(token string) string {
	sum := sha256.Sum256([]byte("telegram-channel-bonus-webhook:" + token))
	return hex.EncodeToString(sum[:])
}

func callTelegramBotAPI[T any](ctx context.Context, token string, method string, payload any) (T, error) {
	var zero T
	body, err := common.Marshal(payload)
	if err != nil {
		return zero, err
	}
	requestURL := telegramBotAPIBaseURL + "/bot" + token + "/" + method
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, requestURL, bytes.NewReader(body))
	if err != nil {
		return zero, err
	}
	req.Header.Set("Content-Type", "application/json")

	client := GetHttpClient()
	if client == nil {
		client = http.DefaultClient
	}
	resp, err := client.Do(req)
	if err != nil {
		return zero, err
	}
	defer resp.Body.Close()

	var result telegramAPIResponse[T]
	if err := common.DecodeJson(resp.Body, &result); err != nil {
		return zero, err
	}
	if resp.StatusCode < http.StatusOK || resp.StatusCode >= http.StatusMultipleChoices || !result.OK {
		if result.Description == "" {
			result.Description = resp.Status
		}
		return zero, fmt.Errorf("Telegram Bot API %s failed: %s", method, result.Description)
	}
	return result.Result, nil
}

func ConfigureTelegramChannelBonusWebhook(ctx context.Context) error {
	if !setting.TelegramChannelBonusEnabled && !common.TelegramOAuthEnabled {
		return nil
	}
	token := strings.TrimSpace(common.TelegramBotToken)
	if token == "" {
		return errors.New("Telegram bot token is empty")
	}
	serverAddress := strings.TrimRight(strings.TrimSpace(system_setting.ServerAddress), "/")
	parsedAddress, err := url.Parse(serverAddress)
	if err != nil || parsedAddress.Scheme != "https" || parsedAddress.Host == "" {
		return errors.New("public HTTPS server address is required for Telegram webhook")
	}
	if setting.TelegramChannelBonusEnabled {
		if _, _, err := NormalizeTelegramChannel(setting.TelegramChannelBonusChannel); err != nil {
			return err
		}
	}
	allowedUpdates := []string{"message", "callback_query", "widget_query"}
	if setting.TelegramChannelBonusEnabled {
		allowedUpdates = append(allowedUpdates, "chat_member")
	}
	payload := map[string]any{
		"url":             serverAddress + "/api/telegram/channel-bonus/webhook",
		"secret_token":    TelegramChannelBonusWebhookSecret(token),
		"allowed_updates": allowedUpdates,
	}
	if _, err = callTelegramBotAPI[bool](ctx, token, "setWebhook", payload); err != nil {
		return err
	}

	commands := []telegramBotCommand{
		{Command: "start", Description: "Главное меню"},
		{Command: "profile", Description: "Мой профиль и баланс"},
		{Command: "bonus", Description: "Бонус за подписку"},
		{Command: "help", Description: "Помощь"},
	}
	if _, err := callTelegramBotAPI[bool](ctx, token, "setMyCommands", map[string]any{"commands": commands}); err != nil {
		common.SysError("Telegram bot command configuration failed: " + err.Error())
	}

	channel := strings.TrimSpace(setting.TelegramChannelBonusChannel)
	profileSettings := []struct {
		method  string
		payload map[string]any
	}{
		{method: "setMyName", payload: map[string]any{"name": "VL API"}},
		{method: "setMyShortDescription", payload: map[string]any{
			"short_description": "Баланс, API-ключи и реферальные бонусы VL API.",
		}},
		{method: "setMyDescription", payload: map[string]any{
			"description": "Официальный бот VL API. Открывайте панель, проверяйте баланс и API-ключи, подтверждайте подписку на " + channel + " и получайте реферальные бонусы.",
		}},
		{method: "setChatMenuButton", payload: map[string]any{
			"menu_button": map[string]any{
				"type":    "web_app",
				"text":    "Открыть VL API",
				"web_app": map[string]any{"url": serverAddress},
			},
		}},
	}
	for _, profileSetting := range profileSettings {
		if _, err := callTelegramBotAPI[bool](ctx, token, profileSetting.method, profileSetting.payload); err != nil {
			common.SysError("Telegram bot profile configuration failed: " + err.Error())
		}
	}
	return nil
}

func TelegramSendMessage(ctx context.Context, chatId int64, text string, buttons [][]TelegramInlineButton) error {
	payload := map[string]any{
		"chat_id":    chatId,
		"text":       text,
		"parse_mode": "HTML",
	}
	if len(buttons) > 0 {
		payload["reply_markup"] = telegramInlineKeyboard{InlineKeyboard: buttons}
	}
	_, err := callTelegramBotAPI[any](ctx, common.TelegramBotToken, "sendMessage", payload)
	return err
}

func TelegramSendWidget(
	ctx context.Context,
	chatId int64,
	widgetHTML string,
	caption string,
	chatData string,
	height int,
) error {
	htmlSize := len([]byte(widgetHTML))
	if htmlSize == 0 || htmlSize > telegramWidgetMaxHTMLBytes {
		return fmt.Errorf("Telegram widget HTML size must be between 1 and %d bytes", telegramWidgetMaxHTMLBytes)
	}
	var compressed bytes.Buffer
	writer, err := zlib.NewWriterLevel(&compressed, zlib.BestCompression)
	if err != nil {
		return err
	}
	if _, err = writer.Write([]byte(widgetHTML)); err != nil {
		return err
	}
	if err = writer.Close(); err != nil {
		return err
	}
	if compressed.Len() > telegramWidgetMaxCompressedBytes {
		return fmt.Errorf("Telegram widget compressed HTML exceeds %d bytes", telegramWidgetMaxCompressedBytes)
	}
	if len([]byte(chatData)) > telegramWidgetMaxDataBytes {
		return fmt.Errorf("Telegram widget chat data exceeds %d bytes", telegramWidgetMaxDataBytes)
	}

	payload := map[string]any{
		"chat_id":       chatId,
		"html":          widgetHTML,
		"caption":       caption,
		"parse_mode":    "HTML",
		"chat_data":     chatData,
		"allow_queries": true,
	}
	if height > 0 {
		payload["height"] = height
	}
	_, err = callTelegramBotAPI[any](ctx, common.TelegramBotToken, "sendWidget", payload)
	return err
}

func TelegramAnswerWidgetQuery(ctx context.Context, queryId string, data string) error {
	if len([]byte(data)) > telegramWidgetMaxDataBytes {
		return fmt.Errorf("Telegram widget query answer exceeds %d bytes", telegramWidgetMaxDataBytes)
	}
	payload := map[string]any{"widget_query_id": queryId}
	if data != "" {
		payload["data"] = data
	}
	_, err := callTelegramBotAPI[bool](ctx, common.TelegramBotToken, "answerWidgetQuery", payload)
	return err
}

func TelegramEditMessageWidgetData(ctx context.Context, chatId int64, messageId int, chatData string) error {
	if len([]byte(chatData)) > telegramWidgetMaxDataBytes {
		return fmt.Errorf("Telegram widget chat data exceeds %d bytes", telegramWidgetMaxDataBytes)
	}
	payload := map[string]any{
		"chat_id":    chatId,
		"message_id": messageId,
		"chat_data":  chatData,
	}
	_, err := callTelegramBotAPI[bool](ctx, common.TelegramBotToken, "editMessageWidgetData", payload)
	return err
}

func TelegramAnswerCallback(ctx context.Context, callbackId string, text string, showAlert bool) error {
	payload := map[string]any{
		"callback_query_id": callbackId,
		"show_alert":        showAlert,
	}
	if text != "" {
		payload["text"] = text
	}
	_, err := callTelegramBotAPI[bool](ctx, common.TelegramBotToken, "answerCallbackQuery", payload)
	return err
}

func TelegramIsChannelMember(ctx context.Context, channel string, telegramId int64) (bool, error) {
	chatId, _, err := NormalizeTelegramChannel(channel)
	if err != nil {
		return false, err
	}
	member, err := callTelegramBotAPI[telegramChatMember](ctx, common.TelegramBotToken, "getChatMember", map[string]any{
		"chat_id": chatId,
		"user_id": telegramId,
	})
	if err != nil {
		return false, err
	}
	return TelegramChannelMemberStatusIsActive(member.Status, member.IsMember), nil
}

func TelegramChannelMemberStatusIsActive(status string, isMember bool) bool {
	switch status {
	case "creator", "administrator", "member":
		return true
	case "restricted":
		return isMember
	default:
		return false
	}
}
