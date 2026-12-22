import { AppUpdateService } from './app-update.service';

describe('AppUpdateService', () => {
    const originalFetch = window.fetch;
    const originalEntries = performance.getEntriesByType;
    const html = (main: string, css: string) => `<script src="main-${main}.js"></script><link href="styles-${css}.css">`;
    const respond = (body: string) => jest.fn().mockResolvedValue({ ok: true, text: async () => body });
    const settle = async () => {
        await Promise.resolve();
        await Promise.resolve();
        await Promise.resolve();
    };
    let service: AppUpdateService;
    let reload: jest.SpyInstance;

    beforeEach(() => {
        jest.useFakeTimers();
        performance.getEntriesByType = jest.fn().mockReturnValue([{ type: 'navigate' }]);
        document.head.insertAdjacentHTML('beforeend', html('OLD', 'CSS'));
        history.replaceState(null, '', '/dashboard');
        reload = jest.spyOn(AppUpdateService.prototype, 'reload').mockImplementation(() => undefined);
        window.fetch = respond(html('NEW', 'CSS'));
    });

    afterEach(() => {
        service?.ngOnDestroy();
        document.head.querySelectorAll('script[src^="main-"],link[href^="styles-"]').forEach((node) => node.remove());
        history.replaceState(null, '', '/');
        window.fetch = originalFetch;
        performance.getEntriesByType = originalEntries;
        jest.restoreAllMocks();
        jest.useRealTimers();
    });

    it('bypasses the HTTP cache and reloads a stale dashboard on launch', async () => {
        service = new AppUpdateService();
        await settle();
        expect(window.fetch).toHaveBeenCalledWith('/index.html', expect.objectContaining({ cache: 'no-store' }));
        expect(reload).toHaveBeenCalledTimes(1);
    });

    it.each(['input', 'visibilitychange'])('avoids automatic reload after %s during startup', async (event) => {
        service = new AppUpdateService();
        document.dispatchEvent(new Event(event));
        await settle();
        expect(service.update()).toBe('NEW.CSS');
        expect(reload).not.toHaveBeenCalled();
    });

    it('keeps a postponed update hidden on immediate resume', async () => {
        history.replaceState(null, '', '/manage/accounts');
        service = new AppUpdateService();
        await settle();
        expect(reload).not.toHaveBeenCalled();
        expect(service.update()).toBe('NEW.CSS');
        service.later();
        document.dispatchEvent(new Event('visibilitychange'));
        await settle();
        expect(service.update()).toBeUndefined();
        jest.advanceTimersByTime(15 * 60 * 1000);
        await settle();
        expect(service.update()).toBe('NEW.CSS');
    });

    it('removes only the completed build marker from the launch URL', async () => {
        history.replaceState(null, '', '/dashboard?source=pwa&coinageBuild=OLD.CSS#summary');
        service = new AppUpdateService();
        await settle();
        expect(location.search + location.hash).toBe('?source=pwa#summary');
        expect(reload).not.toHaveBeenCalled();
    });

    it('avoids a reload loop if the server still serves an older build', async () => {
        history.replaceState(null, '', '/dashboard?coinageBuild=NEW.CSS');
        service = new AppUpdateService();
        await settle();
        expect(reload).not.toHaveBeenCalled();
        expect(service.update()).toBe('NEW.CSS');
    });

    it('detects CSS-only changes on resume and rechecks periodically', async () => {
        window.fetch = respond(html('OLD', 'CSS'));
        service = new AppUpdateService();
        await settle();
        expect(service.update()).toBeUndefined();
        window.fetch = respond(html('OLD', 'NEW'));
        document.dispatchEvent(new Event('visibilitychange'));
        await settle();
        expect(service.update()).toBe('OLD.NEW');
        jest.advanceTimersByTime(15 * 60 * 1000);
        await settle();
        expect(window.fetch).toHaveBeenCalledTimes(2);
        expect(reload).not.toHaveBeenCalled();
    });

    it('ignores a network failure and an unrelated HTML response', async () => {
        window.fetch = respond('<html>Maintenance</html>').mockRejectedValueOnce(new Error('offline'));
        service = new AppUpdateService();
        await settle();
        document.dispatchEvent(new Event('visibilitychange'));
        await settle();
        expect(service.update()).toBeUndefined();
        expect(reload).not.toHaveBeenCalled();
    });
});
