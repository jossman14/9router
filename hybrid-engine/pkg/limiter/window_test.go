package limiter

import (
	"context"
	"sync"
	"testing"
	"time"
)

// fakeClock lets a test move time without sleeping.
type fakeClock struct {
	mu sync.Mutex
	t  time.Time
}

func (c *fakeClock) now() time.Time      { c.mu.Lock(); defer c.mu.Unlock(); return c.t }
func (c *fakeClock) add(d time.Duration) { c.mu.Lock(); c.t = c.t.Add(d); c.mu.Unlock() }

func useFakeClock(t *testing.T) *fakeClock {
	t.Helper()
	c := &fakeClock{t: time.Unix(1_800_000_000, 0)}
	prev := nowFn
	nowFn = c.now
	t.Cleanup(func() { nowFn = prev })
	return c
}

// A fixed window lets 2×rpm through across a boundary; a sliding window must not.
func TestSlidingWindowBlocksBoundaryBurst(t *testing.T) {
	clk := useFakeClock(t)
	e := NewEngine()
	defer e.Stop()
	ctx := context.Background()

	clk.add(59 * time.Second)
	for i := 0; i < 3; i++ {
		if _, err := e.AcquireLease(ctx, "provider", "srb", 3, 0, 0); err != nil {
			t.Fatalf("grant %d: %v", i, err)
		}
	}
	clk.add(2 * time.Second) // 61s: a fixed window would have reset here
	if _, err := e.AcquireLease(ctx, "provider", "srb", 3, 0, 0); err != ErrRateLimit {
		t.Fatalf("expected ErrRateLimit inside the sliding 60s window, got %v", err)
	}
	clk.add(58 * time.Second) // the first grants are now older than 60s
	if _, err := e.AcquireLease(ctx, "provider", "srb", 3, 0, 0); err != nil {
		t.Fatalf("expected grant after the oldest request aged out, got %v", err)
	}
}

// A waiter blocked only by RPM must be granted when the window frees a slot,
// not left waiting for a release that never comes.
func TestRPMWaiterWokenWhenWindowSlides(t *testing.T) {
	prev := windowDuration
	windowDuration = 150 * time.Millisecond
	t.Cleanup(func() { windowDuration = prev })
	e := NewEngine()
	defer e.Stop()
	ctx := context.Background()

	if _, err := e.AcquireLease(ctx, "provider", "rpm-only", 1, 0, 0); err != nil {
		t.Fatal(err)
	}
	start := time.Now()
	if _, err := e.AcquireLease(ctx, "provider", "rpm-only", 1, 0, 2*time.Second); err != nil {
		t.Fatalf("waiter should be granted once the window slides, got %v", err)
	}
	if waited := time.Since(start); waited > time.Second {
		t.Fatalf("waiter woke too late (%v); expected ~150ms", waited)
	}
}
