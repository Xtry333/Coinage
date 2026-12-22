import { computed, Injectable, OnDestroy, signal } from '@angular/core';

interface InstallPrompt extends Event {
    prompt(): Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

@Injectable({ providedIn: 'root' })
export class AppInstallService implements OnDestroy {
    private readonly displayMode = window.matchMedia?.('(display-mode: standalone)');
    public readonly installed = signal(!!this.displayMode?.matches || ('standalone' in navigator && navigator.standalone === true));
    public readonly isAppleMobile = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    private readonly deferred = signal<InstallPrompt | undefined>(undefined);
    public readonly available = computed(() => !!this.deferred());
    public readonly pending = signal(false);

    private readonly capture = (event: Event) => {
        if (this.installed() || !('prompt' in event) || typeof event.prompt !== 'function') return;
        event.preventDefault();
        this.deferred.set(event as InstallPrompt);
    };

    private readonly complete = () => {
        this.installed.set(true);
        this.deferred.set(undefined);
    };

    public constructor() {
        window.addEventListener('beforeinstallprompt', this.capture);
        window.addEventListener('appinstalled', this.complete);
    }

    public async install(): Promise<void> {
        const event = this.deferred();
        if (!event || this.pending()) return;
        this.deferred.set(undefined);
        this.pending.set(true);
        try {
            if ((await event.prompt()).outcome === 'accepted') this.complete();
        } catch {
            // A stale prompt can no longer be used. Show manual instructions instead.
        } finally {
            this.pending.set(false);
        }
    }

    public ngOnDestroy(): void {
        window.removeEventListener('beforeinstallprompt', this.capture);
        window.removeEventListener('appinstalled', this.complete);
    }
}
