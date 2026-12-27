package model

import (
	"context"
	"errors"
	"math"

	"github.com/QuantumNous/new-api/common"
	"gorm.io/gorm"
)

type cacheQuotaResult int

const (
	cacheQuotaInsufficient cacheQuotaResult = iota
	cacheQuotaOK
	cacheQuotaMiss
)

const userQuotaDeltaScript = `
if tonumber(redis.call('HGET', KEYS[1], 'Id') or '0') ~= tonumber(ARGV[2])
  or tonumber(redis.call('HGET', KEYS[1], 'CacheSchema') or '0') ~= tonumber(ARGV[3])
  or redis.call('HEXISTS', KEYS[1], 'Quota') == 0 then
  return -1
end
redis.call('HINCRBY', KEYS[1], 'Quota', ARGV[1])
return 1`

const tokenQuotaDeltaScript = `
if tonumber(redis.call('HGET', KEYS[1], 'Id') or '0') ~= tonumber(ARGV[2])
  or redis.call('HEXISTS', KEYS[1], 'RemainQuota') == 0
  or redis.call('HEXISTS', KEYS[1], 'UsedQuota') == 0 then
  return -1
end
redis.call('HINCRBY', KEYS[1], 'RemainQuota', tonumber(ARGV[1]))
redis.call('HINCRBY', KEYS[1], 'UsedQuota', -tonumber(ARGV[1]))
redis.call('HSET', KEYS[1], 'AccessedTime', ARGV[3])
return 1`

func quotaResultFromLua(result int, err error) (cacheQuotaResult, error) {
	if err != nil {
		return cacheQuotaMiss, err
	}
	switch result {
	case 1:
		return cacheQuotaOK, nil
	case 0:
		return cacheQuotaInsufficient, nil
	default:
		return cacheQuotaMiss, nil
	}
}

func cacheApplyUserQuotaDelta(userID int, delta int64) (cacheQuotaResult, error) {
	result, err := common.RDB.Eval(context.Background(), userQuotaDeltaScript,
		[]string{getUserCacheKey(userID)}, delta, userID, userCacheSchemaVersion).Int()
	return quotaResultFromLua(result, err)
}

func cacheApplyTokenQuotaDelta(id int, key string, delta int64) (cacheQuotaResult, error) {
	result, err := common.RDB.Eval(context.Background(), tokenQuotaDeltaScript,
		[]string{getTokenCacheKey(key)}, delta, id, common.GetTimestamp()).Int()
	return quotaResultFromLua(result, err)
}

func reserveUserQuotaDB(id int, quota int) (bool, error) {
	result := DB.Model(&User{}).
		Where("id = ? AND quota >= ?", id, quota).
		Update("quota", gorm.Expr("quota - ?", quota))
	return result.RowsAffected == 1, result.Error
}

// TryReserveUserQuota atomically checks and deducts a user's wallet quota in
// SQL. Redis is only a read cache; it is invalidated after a durable mutation.
func TryReserveUserQuota(id int, quota int) (bool, error) {
	if quota < 0 {
		return false, errors.New("quota cannot be negative")
	}
	if quota == 0 {
		return true, nil
	}
	reserved, err := reserveUserQuotaDB(id, quota)
	if err != nil || !reserved {
		return reserved, err
	}
	if cacheErr := invalidateUserCache(id); cacheErr != nil {
		common.SysLog(common.LogText("failed to invalidate user quota cache after durable reserve: %s", cacheErr.Error()))
	}
	return true, nil
}

// WalletReservation tracks money actually held for one live billing session.
// BillingSession serializes all mutations, including rollback and cancellation.
type WalletReservation struct {
	token  *SettlementToken
	userID int
	held   int
}

func NewWalletReservation(userID int) *WalletReservation {
	return NewWalletReservationWithToken(userID, nil)
}

func NewWalletReservationWithToken(userID int, token *SettlementToken) *WalletReservation {
	return &WalletReservation{userID: userID, token: token}
}

func (r *WalletReservation) Held() int { return r.held }

func (r *WalletReservation) Reserve(amount int, requireAvailable bool) (bool, error) {
	if amount < 0 || amount > math.MaxInt-r.held {
		return false, errors.New("invalid wallet reservation amount")
	}
	err := adjustWallet(r.userID, amount, r.token, true, requireAvailable, common.MaxWalletQuota)
	if errors.Is(err, errWalletReserveInsufficient) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	r.held += amount
	return true, nil
}

func (r *WalletReservation) Release(amount int) error {
	if amount < 0 || amount > r.held {
		return errors.New("wallet refund exceeds held reservation")
	}
	if amount == 0 {
		return nil
	}
	// Holds can temporarily pull a legacy wallet below the top-up cap. Its
	// current balance cannot tell whether a proven hold is safe to release.
	if err := adjustWallet(r.userID, -amount, r.token, false, false, math.MaxInt); err != nil {
		return err
	}
	r.held -= amount
	return nil
}

// TryReserveTokenQuota atomically checks and deducts a token quota. Unlimited
// tokens skip the balance check but still update remain/used accounting.
func TryReserveTokenQuota(id int, key string, quota int, unlimited bool) (bool, error) {
	if quota < 0 {
		return false, errors.New("quota cannot be negative")
	}
	if quota == 0 {
		return true, nil
	}
	if IsResellerTokenKey(key) {
		return reserveResellerTokenQuota(id, key, quota)
	}
	token := &SettlementToken{ID: id, Key: key, Unlimited: unlimited}
	err := token.adjust(DB, quota, true)
	if errors.Is(err, ErrTokenQuotaInsufficient) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	token.invalidate()
	return true, nil
}
