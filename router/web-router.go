package router

import (
	"embed"
	"net/http"
	"strings"

	"github.com/QuantumNous/new-api/common"
	"github.com/QuantumNous/new-api/controller"
	"github.com/QuantumNous/new-api/middleware"
	"github.com/gin-contrib/gzip"
	"github.com/gin-gonic/gin"
)

// WebAssets holds the embedded dashboard frontend assets.
type WebAssets struct {
	BuildFS   embed.FS
	IndexPage []byte
}

func SetWebRouter(router *gin.Engine, assets WebAssets, pluginDispatcher gin.HandlerFunc) {
	frontendFS := common.EmbedFolder(assets.BuildFS, "web/dist")
	compress := gzip.Gzip(gzip.DefaultCompression)

	router.NoRoute(
		pluginDispatcher,
		middleware.RouteTag("web"),
		func(c *gin.Context) {
			c.Header("Content-Security-Policy", "base-uri 'self'; object-src 'none'; frame-ancestors 'none'")
			c.Header("Permissions-Policy", "camera=(), geolocation=(), microphone=()")
			c.Header("Referrer-Policy", "strict-origin-when-cross-origin")
			c.Header("X-Content-Type-Options", "nosniff")
			c.Header("X-Frame-Options", "DENY")
		},
		func(c *gin.Context) {
			// ServeFrontendFiles sends build files already compressed.
			if !frontendFS.Exists("/", c.Request.URL.Path) {
				compress(c)
			}
		},
		middleware.AccessTokenAudit(),
		middleware.GlobalWebRateLimit(frontendFS),
		middleware.Cache(),
		middleware.ServeFrontendFiles(frontendFS),
		func(c *gin.Context) {
			if strings.HasPrefix(c.Request.RequestURI, "/v1") || strings.HasPrefix(c.Request.RequestURI, "/api") || strings.HasPrefix(c.Request.RequestURI, "/assets") || strings.HasPrefix(c.Request.URL.Path, "/.well-known/") {
				controller.RelayNotFound(c)
				return
			}
			c.Header("Cache-Control", "no-cache")
			preloadAuthChallenge(c)
			c.Data(http.StatusOK, "text/html; charset=utf-8", assets.IndexPage)
		},
	)
}

// Start the widget download alongside the app bundle. The auth form still
// owns rendering and verification. Keep the URL in sync with turnstile.tsx.
func preloadAuthChallenge(c *gin.Context) {
	if c.Request.Method != http.MethodGet {
		return
	}
	switch strings.TrimSuffix(c.Request.URL.Path, "/") {
	case "/sign-up", "/register", "/sign-in", "/forgot-password":
		common.OptionMapRWMutex.RLock()
		enabled := common.TurnstileCheckEnabled && common.TurnstileSiteKey != ""
		common.OptionMapRWMutex.RUnlock()
		if enabled {
			c.Writer.Header().Add("Link", "<https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit>; rel=preload; as=script")
		}
	}
}
