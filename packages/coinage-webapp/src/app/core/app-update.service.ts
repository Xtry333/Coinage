import { Injectable, OnDestroy, signal } from '@angular/core';

const checkInterval = 15 * 60 * 1000;
const launchPaths = ['/', '/dashboard'];

// Angular fingerprints these files in production. Development builds skip update checks.
function buildId(root: ParentNode): string | undefined {
    const main = root.querySelector('script[src^="main-"]')?.getAttribute('src')?.match(/^main-([\w-]+)\.js$/);
    const styles = root.querySelector('link[href^="styles-"]')?.getAttribute('href')?.match(/^styles-([\w-]+)\.css$/);
    return main && styles ? main[1] + '.' + styles[1] : undefined;
}

@Injectable({ providedIn: 'root' })
export class AppUpdateService implements OnDestroy {
    public readonly version = buildId(document);
    private readonly available = signal<string | undefined>(undefined);
    public readonly update = this.available.asReadonly();
    private deferredUntil = 0;
    private timer?: number;
    private request?: AbortController;
    private readonly startupEvents = ['pointerdown', 'keydown', 'input', 'visibilitychange'];
    private startupInterrupted = false;
    private readonly interruptStartup = () => (this.startupInterrupted = true);
    private readonly resume = () => {
        if (!document.hidden) void this.check();
    };

    public constructor() {
        if (!this.version) return;
        const url = new URL(location.href);
        const attempted = url.searchParams.has('coinageBuild');
        if (url.searchParams.get('coinageBuild') === this.version) {
            url.searchParams.delete('coinageBuild');
            history.replaceState(history.state, '', url);
        }
        document.addEventListener('visibilitychange', this.resume);
        window.addEventListener('pageshow', this.onPageShow);
        this.timer = window.setInterval(this.resume, checkInterval);
        // Only a fresh, untouched start may reload automatically. Keep restored forms intact.
        const navigation = performance.getEntriesByType?.('navigation')[0] as PerformanceNavigationTiming | undefined;
        const fresh = !attempted && navigation?.type === 'navigate' && !document.hidden && launchPaths.includes(url.pathname);
        if (fresh) {
            for (const event of this.startupEvents) document.addEventListener(event, this.interruptStartup, true);
        }
        void this.check(fresh).finally(() => this.stopWatchingInput());
    }

    private readonly onPageShow = (event: PageTransitionEvent) => {
        if (event.persisted) this.resume();
    };

    private async check(fresh = false): Promise<void> {
        if (this.request || Date.now() < this.deferredUntil) return;
        this.request = new AbortController();
        const timeout = window.setTimeout(() => this.request?.abort(), 8000);
        try {
            const response = await fetch('/index.html', { cache: 'no-store', signal: this.request.signal });
            if (!response.ok || response.redirected) return;
            const template = document.createElement('template');
            template.innerHTML = await response.text();
            const version = buildId(template.content);
            if (!version) return;
            this.available.set(version === this.version ? undefined : version);
            if (this.update() && fresh && !this.startupInterrupted && !document.hidden && launchPaths.includes(location.pathname)) {
                this.reload();
            }
        } catch {
            // A failed check must not interrupt the current session. Retry on resume or timer.
        } finally {
            window.clearTimeout(timeout);
            this.request = undefined;
        }
    }

    public later(): void {
        this.deferredUntil = Date.now() + checkInterval;
        this.request?.abort();
        this.available.set(undefined);
    }

    public reload(): void {
        const version = this.update();
        if (!version) return;
        const url = new URL(location.href);
        url.searchParams.set('coinageBuild', version);
        location.replace(url.href);
    }

    private stopWatchingInput(): void {
        for (const event of this.startupEvents) document.removeEventListener(event, this.interruptStartup, true);
    }

    public ngOnDestroy(): void {
        this.request?.abort();
        window.clearInterval(this.timer);
        document.removeEventListener('visibilitychange', this.resume);
        window.removeEventListener('pageshow', this.onPageShow);
        this.stopWatchingInput();
    }
}
