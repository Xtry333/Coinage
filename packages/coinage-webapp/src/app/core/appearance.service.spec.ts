import { AppearanceService } from './appearance.service';

describe('AppearanceService', () => {
    const media = window.matchMedia;
    afterEach(() => {
        window.matchMedia = media;
        document.documentElement.classList.remove('dark');
        localStorage.removeItem('coinage-theme');
        jest.restoreAllMocks();
    });

    it('follows changes only in Auto and reads the system again on return', () => {
        const query = Object.assign(new EventTarget(), { matches: false });
        window.matchMedia = () => query as unknown as MediaQueryList;
        localStorage.setItem('coinage-theme', 'unknown');
        const service = new AppearanceService();
        expect(service.mode()).toBe('auto');
        query.matches = true;
        query.dispatchEvent(new Event('change'));
        expect(document.documentElement.classList.contains('dark')).toBe(true);
        service.select('light');
        query.dispatchEvent(new Event('change'));
        expect(service.palette()).toBe('light');
        service.select('auto');
        expect(service.palette()).toBe('dark');
        expect(localStorage.getItem('coinage-theme')).toBe('auto');
        service.ngOnDestroy();
        query.matches = false;
        query.dispatchEvent(new Event('change'));
        expect(service.palette()).toBe('dark');
    });

    it('keeps manual selection when storage is blocked', () => {
        jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
            throw Error();
        });
        jest.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
            throw Error();
        });
        const service = new AppearanceService();
        expect(service.mode()).toBe('auto');
        service.select('dark');
        expect(service.palette()).toBe('dark');
        service.ngOnDestroy();
    });
});
