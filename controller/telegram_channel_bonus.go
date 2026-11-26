package controller

import (
	"context"
	"crypto/hmac"
	"errors"
	"fmt"
	"html"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/model"
	"github.com/QuantumNous/new-api/service"
	"github.com/QuantumNous/new-api/setting"
	"github.com/QuantumNous/new-api/setting/system_setting"
	"github.com/gin-gonic/gin"
)

const telegramChannelBonusCallback = "claim_channel_bonus"

const (
	telegramProfileCallback       = "show_profile"
	telegramBonusMenuCallback     = "show_channel_bonus"
	telegramMainMenuCallback      = "show_main_menu"
	telegramWidgetProfileAction   = "profile"
	telegramWidgetBonusAction     = "bonus"
	telegramBonusRevocationWindow = 30 * 24 * time.Hour
)

type telegramBonusUser struct {
	Id        int64  `json:"id"`
	FirstName string `json:"first_name"`
	LastName  string `json:"last_name"`
	Username  string `json:"username"`
}

type telegramBonusChat struct {
	Id       int64  `json:"id"`
	Username string `json:"username"`
}

type telegramBonusMessage struct {
	Text string             `json:"text"`
	From *telegramBonusUser `json:"from"`
	Chat telegramBonusChat  `json:"chat"`
}

type telegramBonusCallbackQuery struct {
	Id      string                `json:"id"`
	Data    string                `json:"data"`
	From    telegramBonusUser     `json:"from"`
	Message *telegramBonusMessage `json:"message"`
}

type telegramBonusChatMember struct {
	Status   string            `json:"status"`
	IsMember bool              `json:"is_member"`
	User     telegramBonusUser `json:"user"`
}

type telegramBonusChatMemberUpdated struct {
	Chat          telegramBonusChat       `json:"chat"`
	Date          int64                   `json:"date"`
	OldChatMember telegramBonusChatMember `json:"old_chat_member"`
	NewChatMember telegramBonusChatMember `json:"new_chat_member"`
}

type telegramBonusWidgetQuery struct {
	Id        string             `json:"id"`
	From      telegramBonusUser  `json:"from"`
	Chat      *telegramBonusChat `json:"chat"`
	MessageId int                `json:"message_id"`
	Data      string             `json:"data"`
}

type telegramBonusUpdate struct {
	Message       *telegramBonusMessage           `json:"message"`
	CallbackQuery *telegramBonusCallbackQuery     `json:"callback_query"`
	ChatMember    *telegramBonusChatMemberUpdated `json:"chat_member"`
	WidgetQuery   *telegramBonusWidgetQuery       `json:"widget_query"`
}

func ConfigureTelegramChannelBonusWebhook(c *gin.Context) {
	if !setting.TelegramChannelBonusEnabled {
		common.ApiErrorMsg(c, "Telegram 订阅奖励未启用")
		return
	}
	ctx, cancel := context.WithTimeout(c.Request.Context(), 15*time.Second)
	defer cancel()
	if err := service.ConfigureTelegramChannelBonusWebhook(ctx); err != nil {
		common.ApiError(c, err)
		return
	}
	recordManageAudit(c, "telegram.channel_bonus.webhook.configure", nil)
	c.JSON(http.StatusOK, gin.H{"success": true, "message": ""})
}

func TelegramChannelBonusWebhook(c *gin.Context) {
	if (!setting.TelegramChannelBonusEnabled && !common.TelegramOAuthEnabled) || strings.TrimSpace(common.TelegramBotToken) == "" {
		c.Status(http.StatusNotFound)
		return
	}
	expectedSecret := service.TelegramChannelBonusWebhookSecret(common.TelegramBotToken)
	providedSecret := c.GetHeader("X-Telegram-Bot-Api-Secret-Token")
	if !hmac.Equal([]byte(providedSecret), []byte(expectedSecret)) {
		c.Status(http.StatusUnauthorized)
		return
	}

	var update telegramBonusUpdate
	if err := common.DecodeJson(c.Request.Body, &update); err != nil {
		c.Status(http.StatusBadRequest)
		return
	}
	if update.CallbackQuery != nil {
		handleTelegramChannelBonusCallback(c.Request.Context(), update.CallbackQuery)
		c.Status(http.StatusOK)
		return
	}
	if update.WidgetQuery != nil {
		handleTelegramWidgetQuery(c.Request.Context(), update.WidgetQuery)
		c.Status(http.StatusOK)
		return
	}
	if update.Message != nil {
		handleTelegramChannelBonusMessage(c.Request.Context(), update.Message)
		c.Status(http.StatusOK)
		return
	}
	if update.ChatMember != nil {
		if err := handleTelegramChannelMemberUpdate(c.Request.Context(), update.ChatMember); err != nil {
			common.SysError("Telegram channel bonus revocation failed: " + err.Error())
			c.Status(http.StatusInternalServerError)
			return
		}
	}
	c.Status(http.StatusOK)
}

func handleTelegramChannelBonusMessage(ctx context.Context, message *telegramBonusMessage) {
	if message.From == nil || message.Chat.Id == 0 {
		return
	}
	fields := strings.Fields(strings.TrimSpace(message.Text))
	if len(fields) == 0 {
		return
	}
	command := strings.ToLower(fields[0])
	command, _, _ = strings.Cut(command, "@")
	if command == "/start" && len(fields) == 2 {
		if handleTelegramAuthenticationStart(ctx, message.Chat.Id, message.From, fields[1]) {
			return
		}
		if strings.EqualFold(fields[1], "bonus") {
			command = "/bonus"
		}
	}
	switch command {
	case "/start":
		if !telegramUserIsLinked(message.From.Id) {
			sendTelegramAccountBindingPrompt(ctx, message.Chat.Id)
			return
		}
		sendTelegramMainMenu(ctx, message.Chat.Id)
	case "/profile":
		sendTelegramProfile(ctx, message.Chat.Id, message.From.Id)
	case "/bonus":
		if !setting.TelegramChannelBonusEnabled {
			sendTelegramChannelBonusUnavailable(ctx, message.Chat.Id)
			return
		}
		if !telegramUserIsLinked(message.From.Id) {
			sendTelegramAccountBindingPrompt(ctx, message.Chat.Id)
			return
		}
		sendTelegramChannelBonusPrompt(ctx, message.Chat.Id)
	case "/help":
		sendTelegramHelp(ctx, message.Chat.Id)
	}
}

func handleTelegramAuthenticationStart(ctx context.Context, chatId int64, from *telegramBonusUser, parameter string) bool {
	if from == nil || chatId != from.Id {
		return false
	}
	if !strings.HasPrefix(parameter, "login_") && !strings.HasPrefix(parameter, "bind_") {
		return false
	}
	_ = service.TelegramSendMessage(ctx, chatId,
		"🖤 <b>Ссылка устарела</b>\n\nВернитесь на сайт и начните вход через Telegram ещё раз.", nil)
	return true
}

func handleTelegramChannelBonusCallback(ctx context.Context, callback *telegramBonusCallbackQuery) {
	if callback.Id == "" || callback.Message == nil {
		return
	}

	switch callback.Data {
	case telegramChannelBonusCallback:
		if !setting.TelegramChannelBonusEnabled {
			_ = service.TelegramAnswerCallback(ctx, callback.Id, "Реферальная акция сейчас недоступна.", true)
			return
		}
		handleTelegramChannelBonusClaim(ctx, callback)
	case telegramProfileCallback:
		_ = service.TelegramAnswerCallback(ctx, callback.Id, "", false)
		sendTelegramProfile(ctx, callback.Message.Chat.Id, callback.From.Id)
	case telegramBonusMenuCallback:
		_ = service.TelegramAnswerCallback(ctx, callback.Id, "", false)
		if !setting.TelegramChannelBonusEnabled {
			sendTelegramChannelBonusUnavailable(ctx, callback.Message.Chat.Id)
			return
		}
		if !telegramUserIsLinked(callback.From.Id) {
			sendTelegramAccountBindingPrompt(ctx, callback.Message.Chat.Id)
			return
		}
		sendTelegramChannelBonusPrompt(ctx, callback.Message.Chat.Id)
	case telegramMainMenuCallback:
		_ = service.TelegramAnswerCallback(ctx, callback.Id, "", false)
		sendTelegramMainMenu(ctx, callback.Message.Chat.Id)
	}
}

func handleTelegramChannelBonusClaim(ctx context.Context, callback *telegramBonusCallbackQuery) {
	outcome, err := claimTelegramChannelBonus(ctx, callback.From.Id)
	if err != nil {
		common.SysError("Telegram channel bonus claim failed: " + err.Error())
	}
	_ = service.TelegramAnswerCallback(ctx, callback.Id, outcome.Message, true)
	if outcome.BindingRequired {
		sendTelegramAccountBindingPrompt(ctx, callback.Message.Chat.Id)
	}
	if outcome.Notification != "" {
		_ = service.TelegramSendMessage(ctx, callback.Message.Chat.Id, outcome.Notification, telegramBackToMenuButtons())
	}
}

type telegramBonusClaimOutcome struct {
	Code            string
	Message         string
	BindingRequired bool
	Notification    string
}

func claimTelegramChannelBonus(ctx context.Context, telegramID int64) (telegramBonusClaimOutcome, error) {
	if !setting.TelegramChannelBonusEnabled {
		return telegramBonusClaimOutcome{Code: "unavailable", Message: "Реферальная акция сейчас недоступна."}, nil
	}
	isMember, err := service.TelegramIsChannelMember(ctx, setting.TelegramChannelBonusChannel, telegramID)
	if err != nil {
		return telegramBonusClaimOutcome{Code: "retry", Message: "Не удалось проверить подписку. Попробуйте ещё раз позже."}, err
	}
	if !isMember {
		return telegramBonusClaimOutcome{Code: "subscribe", Message: "Сначала подпишитесь на канал, затем повторите проверку."}, nil
	}

	quota, err := common.QuotaFromFloatStrict(setting.TelegramChannelBonusAmountUSD * common.QuotaPerUnit)
	if err != nil || quota <= 0 {
		return telegramBonusClaimOutcome{Code: "configuration", Message: "Размер награды временно настроен неверно. Обратитесь в поддержку."}, errors.New("telegram channel bonus quota is invalid")
	}
	channel, _, err := service.NormalizeTelegramChannel(setting.TelegramChannelBonusChannel)
	if err != nil {
		return telegramBonusClaimOutcome{Code: "configuration", Message: "Настройка канала временно недоступна."}, err
	}
	_, err = model.ClaimTelegramChannelBonus(strconv.FormatInt(telegramID, 10), channel, quota)
	if err != nil {
		switch {
		case errors.Is(err, model.ErrTelegramChannelBonusAlreadyClaimed):
			return telegramBonusClaimOutcome{Code: "pending", Message: "Участие уже зарегистрировано. Награды начислятся после 30 дней непрерывной подписки."}, nil
		case errors.Is(err, model.ErrTelegramChannelBonusUserNotFound):
			return telegramBonusClaimOutcome{Code: "link_required", Message: "Сначала привяжите Telegram в профиле New API.", BindingRequired: true}, nil
		case errors.Is(err, model.ErrTelegramChannelBonusUserDisabled):
			return telegramBonusClaimOutcome{Code: "disabled", Message: "Аккаунт отключён. Обратитесь в поддержку."}, nil
		case errors.Is(err, model.ErrTelegramChannelBonusReferralRequired):
			return telegramBonusClaimOutcome{Code: "referral_required", Message: "Бонус доступен только пользователям, зарегистрированным по реферальной ссылке."}, nil
		default:
			return telegramBonusClaimOutcome{Code: "retry", Message: "Не удалось начислить бонус. Попробуйте ещё раз позже."}, err
		}
	}

	reward := fmt.Sprintf("$%.2f", setting.TelegramChannelBonusAmountUSD)
	inviterReward := telegramQuotaUSD(common.QuotaForInviter)
	return telegramBonusClaimOutcome{
		Code:    "pending",
		Message: "Подписка подтверждена. Награды будут начислены через 30 дней.",
		Notification: "🖤 <b>Награды в ожидании</b>\n\nОставайтесь подписаны 30 дней без перерыва. После финальной проверки вы получите <b>" + reward +
			"</b>, а пригласивший вас пользователь — <b>" + inviterReward + "</b>.",
	}, nil
}

func handleTelegramChannelMemberUpdate(ctx context.Context, update *telegramBonusChatMemberUpdated) error {
	telegramID, eventTime, channel, ok := telegramChannelMemberDeparture(update)
	if !ok {
		return nil
	}
	_, revoked, err := model.RevokeTelegramChannelBonus(
		strconv.FormatInt(telegramID, 10),
		channel,
		eventTime,
		telegramBonusRevocationWindow,
	)
	if err != nil {
		return err
	}
	if !revoked {
		return nil
	}

	text := "🖤 <b>Награды отменены</b>\n\nВы отписались от канала раньше чем через 30 дней. Награды вам и пригласившему пользователю не будут начислены. Повторно участвовать в этой акции нельзя."
	if err := service.TelegramSendMessage(ctx, telegramID, text, telegramBackToMenuButtons()); err != nil {
		common.SysError("Telegram channel bonus revocation notice failed: " + err.Error())
	}
	return nil
}

func telegramChannelMemberDeparture(update *telegramBonusChatMemberUpdated) (int64, time.Time, string, bool) {
	if update == nil || update.Date <= 0 {
		return 0, time.Time{}, "", false
	}
	channel, _, err := service.NormalizeTelegramChannel("@" + strings.TrimPrefix(update.Chat.Username, "@"))
	if err != nil {
		return 0, time.Time{}, "", false
	}
	if !service.TelegramChannelMemberStatusIsActive(update.OldChatMember.Status, update.OldChatMember.IsMember) ||
		service.TelegramChannelMemberStatusIsActive(update.NewChatMember.Status, update.NewChatMember.IsMember) {
		return 0, time.Time{}, "", false
	}
	telegramID := update.NewChatMember.User.Id
	if telegramID == 0 {
		telegramID = update.OldChatMember.User.Id
	}
	if telegramID == 0 {
		return 0, time.Time{}, "", false
	}
	return telegramID, time.Unix(update.Date, 0), channel, true
}

func telegramUserIsLinked(telegramID int64) bool {
	user := &model.User{TelegramId: strconv.FormatInt(telegramID, 10)}
	return user.FillUserByTelegramId() == nil && user.Status == common.UserStatusEnabled
}

type telegramBotWidgetState struct {
	Name     string `json:"name"`
	Balance  string `json:"balance"`
	Used     string `json:"used"`
	Requests int    `json:"requests"`
	Bonus    string `json:"bonus"`
	Notice   string `json:"notice,omitempty"`
	Tone     string `json:"tone,omitempty"`
}

func telegramMainWidgetState(telegramID int64) telegramBotWidgetState {
	state := telegramBotWidgetState{
		Name:    "Telegram не привязан",
		Balance: "—",
		Used:    "—",
		Bonus:   "недоступен",
	}
	user := &model.User{TelegramId: strconv.FormatInt(telegramID, 10)}
	if err := user.FillUserByTelegramId(); err != nil || user.Status != common.UserStatusEnabled {
		return state
	}

	name := strings.TrimSpace(user.DisplayName)
	if name == "" {
		name = strings.TrimSpace(user.Username)
	}
	if name == "" {
		name = "Пользователь #" + strconv.Itoa(user.Id)
	}
	nameRunes := []rune(name)
	if len(nameRunes) > 80 {
		name = string(nameRunes[:80])
	}
	state.Name = name
	state.Balance = telegramQuotaUSD(user.Quota)
	state.Used = telegramQuotaUSD(user.UsedQuota)
	state.Requests = user.RequestCount
	state.Bonus = "доступен после подписки"
	bonus, err := model.GetTelegramChannelBonusByTelegramId(user.TelegramId)
	if err != nil {
		common.SysError("Telegram widget bonus lookup failed: " + err.Error())
	} else if bonus != nil {
		state.Bonus = telegramBonusStatus(bonus, time.Now())
	}
	return state
}

func handleTelegramWidgetQuery(ctx context.Context, query *telegramBonusWidgetQuery) {
	if query == nil || query.Id == "" {
		return
	}
	if query.Chat == nil || query.Chat.Id == 0 || query.Chat.Id != query.From.Id || query.MessageId <= 0 {
		data, _ := common.Marshal(telegramBotWidgetState{
			Name: "VL API", Balance: "—", Used: "—", Bonus: "недоступен",
			Notice: "Виджет работает только в личном чате с ботом.", Tone: "error",
		})
		_ = service.TelegramAnswerWidgetQuery(ctx, query.Id, string(data))
		return
	}

	state := telegramMainWidgetState(query.From.Id)
	bindingRequired := false
	switch query.Data {
	case telegramWidgetProfileAction:
		state.Notice = "Профиль обновлён."
		state.Tone = "ok"
	case telegramWidgetBonusAction:
		verificationCtx, cancel := context.WithTimeout(ctx, 10*time.Second)
		outcome, err := claimTelegramChannelBonus(verificationCtx, query.From.Id)
		cancel()
		if err != nil {
			common.SysError("Telegram widget bonus claim failed: " + err.Error())
		}
		state = telegramMainWidgetState(query.From.Id)
		state.Notice = outcome.Message
		state.Tone = "ok"
		if outcome.Code == "subscribe" || outcome.Code == "link_required" || outcome.Code == "referral_required" {
			state.Tone = "warning"
		} else if err != nil || outcome.Code == "configuration" || outcome.Code == "disabled" || outcome.Code == "unavailable" {
			state.Tone = "error"
		}
		bindingRequired = outcome.BindingRequired
	default:
		state.Notice = "Неизвестное действие виджета."
		state.Tone = "error"
	}

	data, err := common.Marshal(state)
	if err != nil {
		common.SysError("Telegram widget response encoding failed: " + err.Error())
		_ = service.TelegramAnswerWidgetQuery(ctx, query.Id, `{"notice":"Не удалось обновить виджет.","tone":"error"}`)
		return
	}
	if err = service.TelegramAnswerWidgetQuery(ctx, query.Id, string(data)); err != nil {
		common.SysError("Telegram widget query answer failed: " + err.Error())
		return
	}
	if err = service.TelegramEditMessageWidgetData(ctx, query.Chat.Id, query.MessageId, string(data)); err != nil {
		common.SysError("Telegram widget state update failed: " + err.Error())
	}
	if bindingRequired {
		sendTelegramAccountBindingPrompt(ctx, query.Chat.Id)
	}
}

func telegramMainWidgetHTML(serverAddress string, channelURL string, botName string) (string, error) {
	serverJSON, err := common.Marshal(serverAddress)
	if err != nil {
		return "", err
	}
	channelJSON, err := common.Marshal(channelURL)
	if err != nil {
		return "", err
	}
	return fmt.Sprintf(`<!doctype html><html><head><meta charset="utf-8"><style>
:root{color-scheme:light dark}*{box-sizing:border-box}body{margin:0;padding:0;font-family:system-ui,sans-serif;color:var(--tg-theme-text-color);background:var(--tg-theme-bg-color)}
.shell{min-height:420px;padding:18px 16px max(14px,env(safe-area-inset-bottom));display:flex;flex-direction:column;gap:14px;background:linear-gradient(145deg,rgba(16,38,45,.3),rgba(185,131,88,.12));border:1px solid rgba(85,217,238,.35);overflow:hidden}
.top{display:flex;align-items:center;gap:12px}.logo{width:54px;height:54px;display:grid;place-items:center;border-radius:16px;font-size:20px;font-weight:900;color:#e8fbff;background:#102d35;border:1px solid #55d9ee;box-shadow:0 8px 24px rgba(42,194,219,.2)}
.identity{min-width:0;flex:1}.identity h2{margin:0;font-size:20px;line-height:1.1}.handle{margin-top:4px;color:var(--tg-theme-link-color);font-size:12px;overflow-wrap:anywhere}.offer{padding:12px 14px;border-radius:14px;background:rgba(185,131,88,.15);border:1px solid rgba(208,157,111,.5)}.offer strong{display:block;font-family:serif;font-size:21px}.offer span{font-size:12px;color:var(--tg-theme-hint-color)}
.stats{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px}.stat{min-width:0;padding:10px;border-radius:12px;background:var(--tg-theme-secondary-bg-color)}.stat b{display:block;font-size:14px;overflow-wrap:anywhere}.stat small{color:var(--tg-theme-hint-color);font-size:10px}.notice{display:none;padding:9px 11px;border-radius:10px;font-size:12px;background:var(--tg-theme-secondary-bg-color)}.notice.show{display:block}.notice.ok{color:var(--tg-theme-accent-text-color)}.notice.warning{color:#c98b32}.notice.error{color:var(--tg-theme-destructive-text-color)}
.actions{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:8px;margin-top:auto}button{min-height:44px;padding:9px 8px;border-radius:12px;border:0;font:700 12px system-ui;touch-action:none}button.primary{background:#a8734e;color:#fff}button:disabled{opacity:.55}.footer{display:flex;justify-content:space-between;gap:8px;color:var(--tg-theme-hint-color);font-size:10px}@media(max-width:260px){.shell{padding:14px 10px}.offer strong{font-size:18px}.actions{grid-template-columns:1fr}}
</style></head><body><main class="shell"><header class="top"><div class="logo">VL</div><div class="identity"><h2>VL API</h2><div class="handle">%s</div></div></header><section class="offer"><strong>$%.2f ВАМ + %s ПРИГЛАСИВШЕМУ</strong><span>Реферальный бонус после 30 дней подписки</span></section><section class="stats"><div class="stat"><small>ПРОФИЛЬ</small><b id="name">—</b></div><div class="stat"><small>БАЛАНС</small><b id="balance">—</b></div><div class="stat"><small>ИСПОЛЬЗОВАНО</small><b id="used">—</b></div><div class="stat"><small>БОНУС</small><b id="bonus">—</b></div></section><div id="notice" class="notice"></div><section class="actions"><button id="profile">Обновить профиль</button><button id="bonusAction" class="primary">Проверить бонус</button><button id="channel">Подписаться</button><button id="panel">Открыть VL API</button></section><footer class="footer"><span>Запросов: <b id="requests">0</b></span><span>Официальный бот VL API</span></footer></main><script>
const W=TelegramWidget,SITE=%s,CHANNEL=%s;let state={};function text(id,value){document.getElementById(id).textContent=value==null?'—':String(value)}function draw(next){state=next||{};text('name',state.name);text('balance',state.balance);text('used',state.used);text('bonus',state.bonus);text('requests',state.requests||0);const n=document.getElementById('notice');n.textContent=state.notice||'';n.className='notice'+(state.notice?' show '+(state.tone||''):'')}function stored(){try{return JSON.parse(W.chatData||'{}')}catch(e){return {notice:'Не удалось прочитать состояние.',tone:'error'}}}function ask(action,button){button.disabled=true;W.HapticFeedback.impactOccurred('light');W.request(action).then(function(answer){try{if(answer&&answer.result)draw(JSON.parse(answer.result))}catch(e){draw(Object.assign({},state,{notice:'Некорректный ответ бота.',tone:'error'}))}button.disabled=false},function(error){draw(Object.assign({},state,{notice:'Ошибка: '+error.code,tone:'error'}));button.disabled=false})}document.getElementById('profile').onclick=function(){ask('profile',this)};document.getElementById('bonusAction').onclick=function(){ask('bonus',this)};document.getElementById('channel').onclick=function(){W.openTelegramLink(CHANNEL)};document.getElementById('panel').onclick=function(){W.openLink(SITE)};W.onEvent('chatDataChanged',function(){draw(stored())});draw(stored());W.ready();
</script></body></html>`, html.EscapeString(botName), setting.TelegramChannelBonusAmountUSD, telegramQuotaUSD(common.QuotaForInviter), string(serverJSON), string(channelJSON)), nil
}

func sendTelegramMainMenu(ctx context.Context, chatId int64) {
	serverAddress := strings.TrimRight(system_setting.ServerAddress, "/")
	channelURL := "https://t.me/VL_API"
	if _, normalizedURL, err := service.NormalizeTelegramChannel(setting.TelegramChannelBonusChannel); err == nil {
		channelURL = normalizedURL
	}
	botName := strings.TrimSpace(common.TelegramBotName)
	if botName == "" {
		botName = "@OAuth_new_api_yozik_bot"
	} else if !strings.HasPrefix(botName, "@") {
		botName = "@" + botName
	}
	widgetHTML, htmlErr := telegramMainWidgetHTML(serverAddress, channelURL, botName)
	widgetState, stateErr := common.Marshal(telegramMainWidgetState(chatId))
	if htmlErr == nil && stateErr == nil {
		caption := "<b>VL API</b> — профиль, баланс и реферальный бонус. Если виджет не поддерживается, используйте /profile или /bonus."
		if err := service.TelegramSendWidget(ctx, chatId, widgetHTML, caption, string(widgetState), 460); err == nil {
			return
		} else {
			common.SysError("Telegram main widget failed: " + err.Error())
		}
	} else if htmlErr != nil {
		common.SysError("Telegram main widget generation failed: " + htmlErr.Error())
	} else {
		common.SysError("Telegram main widget state encoding failed: " + stateErr.Error())
	}

	text := "🖤 <b>VL API</b>\n\nЕдиный доступ к моделям ИИ через один API-ключ. Здесь можно проверить баланс, открыть ключи и подтвердить реферальный бонус.\n\nВыберите раздел:"
	accountButtons := []service.TelegramInlineButton{{Text: "👤 Профиль", CallbackData: telegramProfileCallback}}
	if setting.TelegramChannelBonusEnabled {
		accountButtons = append(accountButtons, service.TelegramInlineButton{Text: "🎁 Проверить бонус", CallbackData: telegramBonusMenuCallback})
	}
	buttons := [][]service.TelegramInlineButton{
		accountButtons,
		{{Text: "🌐 Открыть VL API", WebApp: &service.TelegramWebAppInfo{URL: serverAddress}}},
		{{Text: "📚 Документация", URL: serverAddress + "/docs"}},
	}
	if err := service.TelegramSendMessage(ctx, chatId, text, buttons); err != nil {
		common.SysError("Telegram main menu failed: " + err.Error())
	}
}

func sendTelegramProfile(ctx context.Context, chatId int64, telegramID int64) {
	user := &model.User{TelegramId: strconv.FormatInt(telegramID, 10)}
	if err := user.FillUserByTelegramId(); err != nil || user.Status != common.UserStatusEnabled {
		sendTelegramAccountBindingPrompt(ctx, chatId)
		return
	}

	bonusStatus := "доступен после подписки"
	bonus, err := model.GetTelegramChannelBonusByTelegramId(user.TelegramId)
	if err != nil {
		common.SysError("Telegram profile bonus lookup failed: " + err.Error())
	} else if bonus != nil {
		bonusStatus = telegramBonusStatus(bonus, time.Now())
	}
	name := user.DisplayName
	if strings.TrimSpace(name) == "" {
		name = user.Username
	}
	text := "🖤 <b>Ваш профиль</b>\n\n" +
		"<b>Имя:</b> " + html.EscapeString(name) + "\n" +
		"<b>ID аккаунта:</b> <code>" + strconv.Itoa(user.Id) + "</code>\n" +
		"<b>Баланс:</b> " + telegramQuotaUSD(user.Quota) + "\n" +
		"<b>Использовано:</b> " + telegramQuotaUSD(user.UsedQuota) + "\n" +
		"<b>Запросов:</b> " + strconv.Itoa(user.RequestCount) + "\n" +
		"<b>Бонус канала:</b> " + bonusStatus
	serverAddress := strings.TrimRight(system_setting.ServerAddress, "/")
	buttons := [][]service.TelegramInlineButton{
		{{Text: "Пополнить баланс", URL: serverAddress + "/wallet"}, {Text: "API-ключи", URL: serverAddress + "/keys"}},
		{{Text: "🎁 Проверить бонус", CallbackData: telegramBonusMenuCallback}},
		{{Text: "← Главное меню", CallbackData: telegramMainMenuCallback}},
	}
	if err := service.TelegramSendMessage(ctx, chatId, text, buttons); err != nil {
		common.SysError("Telegram profile failed: " + err.Error())
	}
}

func telegramBonusStatus(bonus *model.TelegramChannelBonus, now time.Time) string {
	if bonus == nil {
		return "доступен после подписки"
	}
	if bonus.RevokedAt > 0 {
		return "отозван"
	}
	retentionEndsAt := time.Unix(bonus.CreatedAt, 0).Add(telegramBonusRevocationWindow)
	if !now.Before(retentionEndsAt) {
		return "закреплён"
	}
	secondsRemaining := int64(retentionEndsAt.Sub(now) / time.Second)
	daysRemaining := (secondsRemaining + int64(24*time.Hour/time.Second) - 1) / int64(24*time.Hour/time.Second)
	return fmt.Sprintf("в ожидании · осталось %d дн.", daysRemaining)
}

func telegramQuotaUSD(quota int) string {
	if common.QuotaPerUnit <= 0 {
		return "—"
	}
	return fmt.Sprintf("$%.2f", float64(quota)/common.QuotaPerUnit)
}

func sendTelegramHelp(ctx context.Context, chatId int64) {
	text := "🖤 <b>Помощь</b>\n\n" +
		"/start — главное меню\n" +
		"/profile — профиль и баланс\n" +
		"/bonus — бонус за подписку\n" +
		"/help — список команд"
	if err := service.TelegramSendMessage(ctx, chatId, text, telegramBackToMenuButtons()); err != nil {
		common.SysError("Telegram help failed: " + err.Error())
	}
}

func telegramBackToMenuButtons() [][]service.TelegramInlineButton {
	return [][]service.TelegramInlineButton{{{Text: "← Главное меню", CallbackData: telegramMainMenuCallback}}}
}

func sendTelegramChannelBonusPrompt(ctx context.Context, chatId int64) {
	if !setting.TelegramChannelBonusEnabled {
		sendTelegramChannelBonusUnavailable(ctx, chatId)
		return
	}
	channel, channelURL, err := service.NormalizeTelegramChannel(setting.TelegramChannelBonusChannel)
	if err != nil {
		common.SysError("Telegram channel bonus configuration is invalid: " + err.Error())
		return
	}
	reward := fmt.Sprintf("$%.2f", setting.TelegramChannelBonusAmountUSD)
	inviterReward := telegramQuotaUSD(common.QuotaForInviter)
	text := "🖤 <b>Реферальная акция</b>\n\nЕсли вы зарегистрировались по реферальной ссылке, подпишитесь на канал <b>" + html.EscapeString(channel) +
		"</b> и оставайтесь подписаны 30 дней. После финальной проверки вы получите <b>" + reward + "</b>, а пригласивший вас пользователь — <b>" + inviterReward + "</b>."
	buttons := [][]service.TelegramInlineButton{
		{{Text: "📣 Подписаться на канал", URL: channelURL}},
		{{Text: "✅ Проверить подписку", CallbackData: telegramChannelBonusCallback}},
		{{Text: "← Главное меню", CallbackData: telegramMainMenuCallback}},
	}
	if err := service.TelegramSendMessage(ctx, chatId, text, buttons); err != nil {
		common.SysError("Telegram channel bonus prompt failed: " + err.Error())
	}
}

func sendTelegramChannelBonusUnavailable(ctx context.Context, chatId int64) {
	text := "🖤 <b>Реферальная акция сейчас недоступна</b>\n\nВернитесь позже или откройте главное меню."
	if err := service.TelegramSendMessage(ctx, chatId, text, telegramBackToMenuButtons()); err != nil {
		common.SysError("Telegram channel bonus unavailable message failed: " + err.Error())
	}
}

func sendTelegramAccountBindingPrompt(ctx context.Context, chatId int64) {
	securityURL := strings.TrimRight(system_setting.ServerAddress, "/") + "/security"
	text := "<b>Сначала привяжите Telegram</b>\n\nВойдите в New API и привяжите этот Telegram-аккаунт в настройках безопасности. После этого вернитесь сюда и отправьте /bonus."
	buttons := [][]service.TelegramInlineButton{
		{{Text: "Открыть настройки безопасности New API", URL: securityURL}},
		{{Text: "Главное меню", CallbackData: telegramMainMenuCallback}},
	}
	if err := service.TelegramSendMessage(ctx, chatId, text, buttons); err != nil {
		common.SysError("Telegram account binding prompt failed: " + err.Error())
	}
}
