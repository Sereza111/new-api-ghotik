package main

import (
	"context"
	"errors"
	"fmt"
	"net"
	"net/http"
	"strings"
	"sync"
	"time"
)

type httpConnectionContextKey struct{}

// net/http.Shutdown does not wait for hijacked WebSockets. Track the handler
// lifetime too, including its final settlement after the socket has closed.
type httpAccountingDrain struct {
	handler  http.Handler
	mu       sync.RWMutex
	active   sync.WaitGroup
	upgraded sync.Map
	done     chan struct{}
}

func (d *httpAccountingDrain) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	d.mu.RLock()
	if d.done != nil {
		d.mu.RUnlock()
		http.Error(w, http.StatusText(http.StatusServiceUnavailable), http.StatusServiceUnavailable)
		return
	}
	d.active.Add(1)
	defer d.active.Done()
	if strings.EqualFold(r.Header.Get("Upgrade"), "websocket") {
		if conn, ok := r.Context().Value(httpConnectionContextKey{}).(net.Conn); ok {
			d.upgraded.Store(conn, struct{}{})
			defer d.upgraded.Delete(conn)
		}
	}
	d.mu.RUnlock()
	d.handler.ServeHTTP(w, r)
}

func (d *httpAccountingDrain) startDrain() <-chan struct{} {
	d.mu.Lock()
	defer d.mu.Unlock()
	if d.done == nil {
		d.done = make(chan struct{})
		go func() {
			d.upgraded.Range(func(key, _ any) bool { _ = key.(net.Conn).Close(); return true })
			d.active.Wait()
			close(d.done)
		}()
	}
	return d.done
}

func waitForDrain(ctx context.Context, done <-chan struct{}) error {
	select {
	case <-done:
		return nil
	case <-ctx.Done():
		return ctx.Err()
	}
}

// Reserve a part of the existing shutdown budget for persistence, even if a
// handler is stuck. Neither the dashboard nor the task runner can monopolise it.
func shutdownAccounting(srv *http.Server, handlers *httpAccountingDrain, tasksDone <-chan struct{}, timeout time.Duration, stopBatch, stopDashboard func(context.Context) error) error {
	ctx, cancel := context.WithTimeout(context.Background(), timeout)
	defer cancel()
	drain, stop := context.WithTimeout(ctx, timeout-min(timeout/3, 10*time.Second))
	defer stop()
	requestsDone := handlers.startDrain()
	var errs []error
	if err := srv.Shutdown(drain); err != nil {
		errs = append(errs, fmt.Errorf("http server: %w", err))
		_ = srv.Close()
	}
	if err := waitForDrain(drain, requestsDone); err != nil {
		errs = append(errs, fmt.Errorf("handlers: %w", err))
	}
	if err := waitForDrain(drain, tasksDone); err != nil {
		errs = append(errs, fmt.Errorf("scheduled tasks: %w", err))
	}
	stop()
	var wg sync.WaitGroup
	var batchErr, dashboardErr error
	if stopBatch != nil {
		wg.Go(func() { batchErr = stopBatch(ctx) })
	}
	if stopDashboard != nil {
		wg.Go(func() { dashboardErr = stopDashboard(ctx) })
	}
	wg.Wait()
	if batchErr != nil {
		errs = append(errs, fmt.Errorf("usage statistics: %w", batchErr))
	}
	if dashboardErr != nil {
		errs = append(errs, fmt.Errorf("dashboard: %w", dashboardErr))
	}
	return errors.Join(errs...)
}
