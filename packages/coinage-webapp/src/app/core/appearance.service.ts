import { computed, Injectable, OnDestroy, signal } from '@angular/core';

export type ThemeMode = 'light' | 'auto' | 'dark';

@Injectable({ providedIn: 'root' })
export class AppearanceService implements OnDestroy {
    private readonly preference = signal<ThemeMode>('auto');
    public readonly mode = this.preference.asReadonly();
    private readonly systemDark = signal(false);
    public readonly palette = computed(() => (this.mode() === 'auto' ? (this.systemDark() ? 'dark' : 'light') : this.mode()));
    private readonly media = typeof window !== 'undefined' ? window.matchMedia?.('(prefers-color-scheme: dark)') : undefined;
    private readonly sync = () => {
        this.systemDark.set(!!this.media?.matches);
        if (typeof document === 'undefined') return;
        const dark = this.palette() === 'dark';
        document.documentElement.classList.toggle('dark', dark);
        document.querySelector('meta[name="theme-color"]')?.setAttribute('content', dark ? '#090f1d' : '#f4f5f7');
    };

    public constructor() {
        let saved;
        try {
            saved = localStorage.getItem('coinage-theme');
        } catch {
            /* Private browsing */
        }
        this.apply(saved === 'light' || saved === 'dark' ? saved : 'auto');
    }

    public select(mode: ThemeMode) {
        this.apply(mode);
        try {
            localStorage.setItem('coinage-theme', mode);
        } catch {
            /* Keep in memory */
        }
    }

    private apply(mode: ThemeMode) {
        this.media?.removeEventListener?.('change', this.sync);
        this.preference.set(mode);
        if (mode === 'auto') this.media?.addEventListener?.('change', this.sync);
        this.sync();
    }

    public ngOnDestroy() {
        this.media?.removeEventListener?.('change', this.sync);
    }
}
