import { NO_ERRORS_SCHEMA } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, convertToParamMap } from '@angular/router';
import { RouterTestingModule } from '@angular/router/testing';
import { of } from 'rxjs';

import { NavigatorService } from '../app-routing/navigator.service';
import { CoinageDataService } from '../services/coinage.data-service';
import { NotificationService } from '../services/notification.service';
import { TransferItemDetailsComponent } from './transfer-item-details.component';

describe('TransferItemDetailsComponent', () => {
    let component: TransferItemDetailsComponent;
    let fixture: ComponentFixture<TransferItemDetailsComponent>;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [RouterTestingModule],
            declarations: [TransferItemDetailsComponent],
            providers: [
                { provide: ActivatedRoute, useValue: { paramMap: of(convertToParamMap({ id: '12' })) } },
                {
                    provide: CoinageDataService,
                    useValue: {
                        getItemDetails: jest.fn().mockResolvedValue({
                            id: 12,
                            itemName: 'Milk',
                            description: null,
                            isArchived: false,
                            tags: [{ id: 2, name: 'Food', color: null }],
                            usedPackaging: [],
                            transfersWithItems: [],
                            createdDate: new Date('2026-11-01T12:00:00.000Z'),
                            editedDate: new Date('2026-11-02T12:00:00.000Z'),
                        }),
                    },
                },
                { provide: NavigatorService, useValue: { goTo: jest.fn(), goToNotFoundPage: jest.fn() } },
                { provide: NotificationService, useValue: { push: jest.fn() } },
            ],
            schemas: [NO_ERRORS_SCHEMA],
        }).compileComponents();

        fixture = TestBed.createComponent(TransferItemDetailsComponent);
        component = fixture.componentInstance;
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
    });

    it('should create', () => {
        expect(component).toBeTruthy();
    });

    it('shows a nonempty description under the details with line breaks intact', () => {
        component.item.description = 'Keep refrigerated.\nUse within three days.';
        fixture.detectChanges();
        const description: HTMLElement = fixture.nativeElement.querySelector('app-section[header="Description"] p');
        expect(description.textContent).toBe('Keep refrigerated.\nUse within three days.');
        expect(description.classList.contains('whitespace-pre-wrap')).toBe(true);
        expect(fixture.nativeElement.querySelector('textarea')).toBeNull();
    });

    it.each([null, ''])('hides an empty description (%p)', (description) => {
        component.item.description = description;
        fixture.detectChanges();
        expect(fixture.nativeElement.querySelector('app-section[header="Description"]')).toBeNull();
    });

    it('links to the dedicated edit page while displaying item tags read-only', () => {
        const editLink: HTMLAnchorElement = fixture.nativeElement.querySelector('a');
        expect(editLink.getAttribute('href')).toBe('/item/edit/12');
        expect(editLink.textContent?.trim()).toBe('Edit item');
        expect(fixture.nativeElement.querySelector('app-tag-badges')).not.toBeNull();
        expect(fixture.nativeElement.querySelector('app-tag-selector')).toBeNull();
        expect(fixture.nativeElement.textContent).toContain('Available for new transfers');
    });

    it('identifies archived items as unavailable for new transfers', () => {
        component.item.isArchived = true;
        fixture.detectChanges();

        expect(fixture.nativeElement.textContent).toContain('Archived — hidden from new transfers');
    });

    it('shows declared measurements without falling back to item/shared compatibility sizes', () => {
        component.item.usedPackaging = [
            { id: 1, name: 'Unknown package', measurements: [] },
            { id: 2, name: 'Measured bottle', measurements: [{ kind: 'volume', value: 2, unit: 'l' }] },
        ];
        fixture.detectChanges();
        const text = fixture.nativeElement.textContent;
        expect(text).toContain('Unknown package');
        expect(text).toContain('Measured bottle');
        expect(text).toContain('2 l');
        expect(text).not.toContain('900');
        expect(text).not.toContain('800');
        expect(text).not.toContain('500');
    });

    it('shows created and edited dates below the transfers table', () => {
        const metadata: HTMLParagraphElement | null = fixture.nativeElement.querySelector('p.mt-4');

        expect(metadata?.textContent).toContain('Created:');
        expect(metadata?.textContent).toContain('Last edited:');
        expect(Array.from(metadata?.querySelectorAll('time') ?? []).map((time) => time.getAttribute('datetime'))).toEqual([
            '2026-11-01T12:00:00.000Z',
            '2026-11-02T12:00:00.000Z',
        ]);
    });
});
