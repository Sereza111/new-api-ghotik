package openai

import (
	"fmt"
	"sync"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/logger"
	relaycommon "github.com/QuantumNous/new-api/relay/common"
	"github.com/QuantumNous/new-api/relay/helper"
	"github.com/QuantumNous/new-api/relaykit/dto"
	"github.com/QuantumNous/new-api/relaykit/types"
	"github.com/QuantumNous/new-api/service"

	"github.com/bytedance/gopkg/util/gopool"
	"github.com/gin-gonic/gin"
	"github.com/gorilla/websocket"
)

func OpenaiRealtimeHandler(c *gin.Context, info *relaycommon.RelayInfo) (*types.NewAPIError, *dto.RealtimeUsage) {
	if info == nil || info.ClientWs == nil || info.TargetWs == nil {
		return types.NewError(fmt.Errorf("invalid websocket connection"), types.ErrorCodeBadResponse), nil
	}

	info.IsStream = true
	clientConn := info.ClientWs
	targetConn := info.TargetWs

	clientClosed := make(chan struct{})
	targetClosed := make(chan struct{})
	errChan := make(chan error, 2)

	var usage realtimeUsageTracker

	gopool.Go(func() {
		defer func() {
			if r := recover(); r != nil {
				errChan <- fmt.Errorf("panic in client reader: %v", r)
			}
		}()
		for {
			select {
			case <-c.Done():
				return
			default:
				_, message, err := clientConn.ReadMessage()
				if err != nil {
					if !websocket.IsCloseError(err, websocket.CloseNormalClosure, websocket.CloseGoingAway) {
						errChan <- fmt.Errorf("error reading from client: %v", err)
					}
					close(clientClosed)
					return
				}

				realtimeEvent := &dto.RealtimeEvent{}
				err = common.Unmarshal(message, realtimeEvent)
				if err != nil {
					errChan <- fmt.Errorf("error unmarshalling message: %v", err)
					return
				}

				if err := usage.observe(c, info, realtimeEvent, true); err != nil {
					errChan <- err
					return
				}
				err = helper.WssString(c, targetConn, string(message))
				if err != nil {
					errChan <- fmt.Errorf("error writing to target: %v", err)
					return
				}
			}
		}
	})

	gopool.Go(func() {
		defer func() {
			if r := recover(); r != nil {
				errChan <- fmt.Errorf("panic in target reader: %v", r)
			}
		}()
		for {
			select {
			case <-c.Done():
				return
			default:
				_, message, err := targetConn.ReadMessage()
				if err != nil {
					if !websocket.IsCloseError(err, websocket.CloseNormalClosure, websocket.CloseGoingAway) {
						errChan <- fmt.Errorf("error reading from target: %v", err)
					}
					close(targetClosed)
					return
				}
				realtimeEvent := &dto.RealtimeEvent{}
				err = common.Unmarshal(message, realtimeEvent)
				if err != nil {
					errChan <- fmt.Errorf("error unmarshalling message: %v", err)
					return
				}

				if err := usage.observe(c, info, realtimeEvent, false); err != nil {
					errChan <- err
					return
				}
				err = helper.WssString(c, clientConn, string(message))
				if err != nil {
					errChan <- fmt.Errorf("error writing to client: %v", err)
					return
				}
			}
		}
	})

	select {
	case <-clientClosed:
	case <-targetClosed:
	case err := <-errChan:
		logger.LogError(c, common.LogText("realtime error: %s", err.Error()))
	case <-c.Done():
	}

	return nil, usage.finish(c, info)
}

// The two WebSocket readers share audio formats, tools, estimates, and the
// bill. Serialize just their accounting. Network I/O stays outside the lock.
type realtimeUsageTracker struct {
	mu           sync.Mutex
	local, total dto.RealtimeUsage
	closed       bool
}

func (u *realtimeUsageTracker) observe(c *gin.Context, info *relaycommon.RelayInfo, event *dto.RealtimeEvent, input bool) error {
	u.mu.Lock()
	defer u.mu.Unlock()
	if u.closed {
		return nil
	}
	if !input {
		info.SetFirstResponseTime()
		if event.Type == dto.RealtimeEventTypeSessionUpdated || event.Type == dto.RealtimeEventTypeSessionCreated {
			if session := event.Session; session != nil {
				info.InputAudioFormat = common.GetStringIfEmpty(session.InputAudioFormat, info.InputAudioFormat)
				info.OutputAudioFormat = common.GetStringIfEmpty(session.OutputAudioFormat, info.OutputAudioFormat)
			}
			return nil
		}
	} else if event.Type == dto.RealtimeEventTypeSessionUpdate && event.Session != nil && event.Session.Tools != nil {
		info.RealtimeTools = event.Session.Tools
	}
	done := !input && event.Type == dto.RealtimeEventTypeResponseDone
	if done && event.Response != nil && event.Response.Usage != nil {
		// Authoritative usage supersedes both local directions for this turn.
		u.local = dto.RealtimeUsage{}
		info.IsFirstRequest = false
		return preConsumeUsage(c, info, event.Response.Usage, &u.total)
	}
	text, audio, err := service.CountTokenRealtime(info, *event, info.UpstreamModelName)
	if err != nil {
		return fmt.Errorf("counting realtime tokens: %w", err)
	}
	u.local.TotalTokens += text + audio
	if input || done {
		u.local.InputTokens += text + audio
		u.local.InputTokenDetails.TextTokens += text
		u.local.InputTokenDetails.AudioTokens += audio
	} else {
		u.local.OutputTokens += text + audio
		u.local.OutputTokenDetails.TextTokens += text
		u.local.OutputTokenDetails.AudioTokens += audio
	}
	if !done {
		return nil
	}
	info.IsFirstRequest = false
	local := u.local
	u.local = dto.RealtimeUsage{}
	return preConsumeUsage(c, info, &local, &u.total)
}

func (u *realtimeUsageTracker) finish(c *gin.Context, info *relaycommon.RelayInfo) *dto.RealtimeUsage {
	u.mu.Lock()
	defer u.mu.Unlock()
	if !u.closed {
		u.closed = true
		// Failed per-turn reservations are already in total. The final
		// settlement reconciles them against the confirmed hold exactly once.
		if u.local.TotalTokens != 0 && !info.RealtimeCommitUnknown {
			if err := preConsumeUsage(c, info, &u.local, &u.total); err != nil {
				logger.LogError(c, common.LogText("realtime error: %s", err.Error()))
			}
		}
	}
	return &u.total
}

func preConsumeUsage(ctx *gin.Context, info *relaycommon.RelayInfo, usage *dto.RealtimeUsage, totalUsage *dto.RealtimeUsage) error {
	if usage == nil || totalUsage == nil {
		return fmt.Errorf("invalid usage pointer")
	}

	totalUsage.TotalTokens += usage.TotalTokens
	totalUsage.InputTokens += usage.InputTokens
	totalUsage.OutputTokens += usage.OutputTokens
	totalUsage.InputTokenDetails.CachedTokens += usage.InputTokenDetails.CachedTokens
	totalUsage.InputTokenDetails.TextTokens += usage.InputTokenDetails.TextTokens
	totalUsage.InputTokenDetails.AudioTokens += usage.InputTokenDetails.AudioTokens
	totalUsage.OutputTokenDetails.TextTokens += usage.OutputTokenDetails.TextTokens
	totalUsage.OutputTokenDetails.AudioTokens += usage.OutputTokenDetails.AudioTokens
	// clear usage
	return service.PreWssConsumeQuota(ctx, info, usage)
}
