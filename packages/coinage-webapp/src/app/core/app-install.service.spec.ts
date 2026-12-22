import { AppInstallService } from './app-install.service';

describe('AppInstallService', () => {
    const matchMedia = window.matchMedia;
    let service: AppInstallService;

    afterEach(() => {
        service.ngOnDestroy();
        window.matchMedia = matchMedia;
        jest.restoreAllMocks();
    });

    it('recognizes iPads that use a desktop user agent', () => {
        jest.spyOn(navigator, 'platform', 'get').mockReturnValue('MacIntel');
        Object.defineProperty(navigator, 'maxTouchPoints', { configurable: true, value: 5 });
        try {
            service = new AppInstallService();
            expect(service.isAppleMobile).toBe(true);
        } finally {
            Reflect.deleteProperty(navigator, 'maxTouchPoints');
        }
    });

    it('does not offer installation inside the standalone app', () => {
        window.matchMedia = () => ({ matches: true }) as MediaQueryList;
        service = new AppInstallService();
        expect(service.installed()).toBe(true);
    });

    it('keeps manual instructions available after dismissal and accepts a fresh prompt', async () => {
        service = new AppInstallService();
        const prompt = jest.fn().mockResolvedValue({ outcome: 'dismissed' });
        const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), { prompt });
        window.dispatchEvent(event);
        expect(event.defaultPrevented).toBe(true);
        await Promise.all([service.install(), service.install()]);
        expect(prompt).toHaveBeenCalledTimes(1);
        expect(service.available()).toBe(false);
        expect(service.installed()).toBe(false);
        window.dispatchEvent(Object.assign(new Event('beforeinstallprompt'), { prompt }));
        expect(service.available()).toBe(true);
        window.dispatchEvent(new Event('appinstalled'));
        expect(service.installed()).toBe(true);
        expect(service.available()).toBe(false);
    });

    it('falls back to manual installation if the browser rejects the prompt', async () => {
        service = new AppInstallService();
        const prompt = jest.fn().mockRejectedValue(new Error('Expired'));
        window.dispatchEvent(Object.assign(new Event('beforeinstallprompt'), { prompt }));
        await service.install();
        expect(service.pending()).toBe(false);
        expect(service.available()).toBe(false);
        expect(service.installed()).toBe(false);
    });
});
