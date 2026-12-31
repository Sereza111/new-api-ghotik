package middleware

import (
	"bytes"
	"errors"
	"io"
	"net/http"

	"github.com/QuantumNous/new-api/common"
	"github.com/gin-gonic/gin"
)

var errLargeResponsesBusy = errors.New("another large request is running, retry shortly")

type largeResponsesReader struct {
	io.ReadCloser
	remaining int64
	slot      chan struct{}
	held      bool
}

func (r *largeResponsesReader) Read(p []byte) (int, error) {
	n, err := r.ReadCloser.Read(p)
	if !r.held {
		r.remaining -= int64(n)
		if r.remaining < 0 {
			select {
			case r.slot <- struct{}{}:
				r.held = true
			default:
				return 0, errLargeResponsesBusy
			}
		}
	}
	return n, err
}

// LimitLargeResponses is opt-in on small hosts. It runs after decompression,
// but only reads when the authenticated route consumes the body. Keep the
// slot through relay and cleanup, not just until the upload finishes.
func LimitLargeResponses() gin.HandlerFunc {
	threshold := int64(common.GetEnvOrDefault("RESPONSES_LARGE_BODY_MB", 0)) << 20
	slot := make(chan struct{}, 1)
	return func(c *gin.Context) {
		path := c.FullPath()
		if threshold <= 0 || c.Request.Body == nil || c.Request.Method != http.MethodPost ||
			(path != "/v1/responses" && path != "/v1/responses/compact") {
			c.Next()
			return
		}
		body := &largeResponsesReader{
			ReadCloser: c.Request.Body,
			remaining:  threshold,
			slot:       slot,
		}
		c.Request.Body = body
		defer func() {
			if body.held {
				<-slot
			}
		}()
		c.Next()
	}
}

func AnonymousRequestBodyLimit() gin.HandlerFunc {
	return func(c *gin.Context) {
		maxBytes := common.GetAnonymousRequestBodyLimitBytes()
		if maxBytes <= 0 || c.Request.Body == nil {
			c.Next()
			return
		}

		originalBody := c.Request.Body
		limitedBody, err := readAnonymousRequestBody(originalBody, maxBytes)
		_ = originalBody.Close()
		if err != nil {
			if common.IsRequestBodyTooLargeError(err) {
				c.AbortWithStatus(http.StatusRequestEntityTooLarge)
				return
			}
			c.AbortWithStatus(http.StatusBadRequest)
			return
		}

		c.Request.Body = io.NopCloser(bytes.NewReader(limitedBody))
		c.Request.ContentLength = int64(len(limitedBody))
		c.Next()
	}
}

func readAnonymousRequestBody(body io.Reader, maxBytes int64) ([]byte, error) {
	data, err := io.ReadAll(io.LimitReader(body, maxBytes+1))
	if err != nil {
		return nil, err
	}
	if int64(len(data)) > maxBytes {
		return nil, common.ErrRequestBodyTooLarge
	}
	return data, nil
}
