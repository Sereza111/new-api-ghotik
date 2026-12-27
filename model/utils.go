package model

import (
	"context"
	"database/sql/driver"
	"errors"
	"fmt"
	"math"
	"sync"
	"time"

	"github.com/QuantumNous/new-api/common"
	"gorm.io/gorm"
)

// Only statistics may be buffered. The wallet and key are already durable
// when a handler publishes its counters.
type batchRow struct {
	channel bool
	id      int
}
type batchDelta struct{ used, requests int }

var (
	batchUpdateMu     sync.Mutex
	batchUpdateStores = make(map[batchRow]batchDelta)
)

func InitBatchUpdater() func(context.Context) error {
	return startAccountingWriter(func() time.Duration {
		return time.Duration(max(1, common.BatchUpdateInterval)) * time.Second
	}, flushBatch)
}

// Periodic writes and the final drain have one owner. A shutdown cancels
// in-flight statements and gives the final pass an independent deadline.
func startAccountingWriter(interval func() time.Duration, flush func(context.Context) (error, error)) func(context.Context) error {
	periodic, cancel := context.WithCancel(context.Background())
	stop := make(chan context.Context, 1)
	done := make(chan struct{})
	var once sync.Once
	var result error
	go func() {
		defer close(done)
		timer := time.NewTimer(interval())
		defer timer.Stop()
		for {
			select {
			case <-timer.C:
				retry, unknown := flush(periodic)
				if err := errors.Join(retry, unknown); err != nil {
					common.SysError(fmt.Sprintf("periodic usage write: %v", err))
				}
				if unknown != nil {
					result = unknown
				}
				timer.Reset(interval())
			case ctx := <-stop:
				delay := 50 * time.Millisecond
				for {
					retry, unknown := flush(ctx)
					if unknown != nil {
						result = unknown
					}
					if retry == nil {
						return
					}
					select {
					case <-ctx.Done():
						result = errors.Join(result, retry, ctx.Err())
						return
					case <-time.After(delay):
						delay = min(2*delay, time.Second)
					}
				}
			}
		}
	}()
	return func(ctx context.Context) error {
		once.Do(func() { stop <- ctx; cancel() })
		select {
		case <-done:
			return result
		case <-ctx.Done():
			return ctx.Err()
		}
	}
}

// A canceled query can be retried after rollback. Once COMMIT starts, an
// unacknowledged result must never be treated as an ordinary retry.
func writeUsageRow(ctx context.Context, write func(*gorm.DB) error) (unknown bool, err error) {
	if err := ctx.Err(); err != nil {
		return false, err
	}
	statement, cancel := context.WithCancel(context.WithoutCancel(ctx))
	defer cancel()
	stopCancel := context.AfterFunc(ctx, cancel)
	defer stopCancel()
	committing := false
	err = DB.WithContext(statement).Transaction(func(tx *gorm.DB) error {
		if err := write(tx); err != nil {
			return err
		}
		stopCancel()
		if err := ctx.Err(); err != nil {
			return err
		}
		committing = true
		return nil
	})
	return committing && err != nil && !errors.Is(err, driver.ErrBadConn), err
}

func queueUsage(row batchRow, delta batchDelta) {
	if delta == (batchDelta{}) {
		return
	}
	batchUpdateMu.Lock()
	defer batchUpdateMu.Unlock()
	old := batchUpdateStores[row]
	batchUpdateStores[row] = batchDelta{used: sumBatchDelta(row, old.used, delta.used), requests: sumBatchDelta(row, old.requests, delta.requests)}
}

func sumBatchDelta(row batchRow, old, value int) int {
	sum := old + value
	if (value > 0 && sum < old) || (value < 0 && sum > old) {
		common.SysError(fmt.Sprintf("batch statistics overflow: channel=%t id=%d old=%d value=%d", row.channel, row.id, old, value))
		if value > 0 {
			return math.MaxInt
		}
		return math.MinInt
	}
	return sum
}

func flushBatch(ctx context.Context) (retryErr, commitErr error) {
	batchUpdateMu.Lock()
	rows := batchUpdateStores
	batchUpdateStores = make(map[batchRow]batchDelta)
	batchUpdateMu.Unlock()
	for row, delta := range rows {
		unknown, err := writeUsageRow(ctx, func(tx *gorm.DB) error {
			if row.channel {
				return tx.Model(&Channel{}).Where("id = ?", row.id).Update("used_quota", gorm.Expr("used_quota + ?", delta.used)).Error
			}
			return tx.Model(&User{}).Where("id = ?", row.id).Updates(map[string]any{
				"used_quota":    gorm.Expr("used_quota + ?", delta.used),
				"request_count": gorm.Expr("request_count + ?", delta.requests),
			}).Error
		})
		if err == nil {
			continue
		}
		if unknown {
			commitErr = fmt.Errorf("batch commit unknown (channel=%t id=%d usage=%d requests=%d): %w", row.channel, row.id, delta.used, delta.requests, err)
			common.SysError(commitErr.Error())
			continue
		}
		queueUsage(row, delta)
		retryErr = fmt.Errorf("batch row pending (channel=%t id=%d): %w", row.channel, row.id, err)
	}
	return retryErr, commitErr
}

func RecordExist(err error) (bool, error) {
	if err == nil {
		return true, nil
	}
	if errors.Is(err, gorm.ErrRecordNotFound) {
		return false, nil
	}
	return false, err
}

func shouldUpdateRedis(fromDB bool, err error) bool {
	return common.RedisEnabled && fromDB && err == nil
}
