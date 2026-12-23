import { HttpClientTestingModule } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute } from '@angular/router';
import { RouterTestingModule } from '@angular/router/testing';
import { NgSelectModule } from '@ng-select/ng-select';
import { of, Subject } from 'rxjs';

import { BaseResponseDTO, TransferTypeEnum } from '@app/interfaces';

import { CoinageRoutes } from '../app-routing/app-routes';
import { NavigatorService } from '../app-routing/navigator.service';
import { DialogNgSelectDirective } from '../core/directives/dialog-ng-select.directive';
import { NumberInputDirective } from '../core/directives/number-input.directive';
import { CreateEditTransferComponent } from '../create-edit-transfer/create-edit-transfer.component';
import { ItemShoppingListComponent } from '../create-edit-transfer/item-shopping-list/item-shopping-list.component';
import { MathAbsPipe } from '../pipes/math-abs.pipe';
import { CoinageDataService } from '../services/coinage.data-service';
import { TransferDetailsComponent } from './transfer-details.component';

describe('TransferDetailsComponent', () => {
    let component: TransferDetailsComponent;
    let fixture: ComponentFixture<TransferDetailsComponent>;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [RouterTestingModule, HttpClientTestingModule, NgSelectModule, DialogNgSelectDirective, NumberInputDirective],
            declarations: [TransferDetailsComponent, CreateEditTransferComponent, ItemShoppingListComponent, MathAbsPipe],
            providers: [
                {
                    provide: ActivatedRoute,
                    useValue: {
                        paramMap: of({
                            get: () => {
                                return 1;
                            },
                        }),
                    },
                },
            ],
        }).compileComponents();
    });

    beforeEach(async () => {
        jest.spyOn(CoinageDataService.prototype, 'getTransferDetails').mockImplementation((id: number) =>
            Promise.resolve({
                id,
                amount: 123.1,
                type: TransferTypeEnum.OUTCOME,
                date: new Date('2021-05-16'),
                accountingDate: new Date('2021-05-16'),
                categoryPath: [],
                contractor: 'Abc',
                otherTransfers: [],
                name: '',
                description: null,
                categoryId: 1,
                contractorId: 1,
                originAccount: { id: 1, name: 'Origin' },
                targetAccount: { id: 17, name: 'Target' },
                tags: [],
                createdDate: new Date('2021-05-16'),
                editedDate: new Date('2021-05-16'),
                items: [],
                receipt: null,
                isPlanned: false,
                isRefundable: false,
                parentId: null,
                isInternal: false,
                isEthereal: false,
            } as any),
        );
        fixture = TestBed.createComponent(TransferDetailsComponent);
        component = fixture.componentInstance;
        fixture.detectChanges();
        await fixture.whenStable();
        fixture.detectChanges();
    });

    it('should create component and show page', () => {
        expect(component).toBeTruthy();
    });

    it('should show page', () => {});

    it.each([false, true])('opens and saves a reviewed duplicate with an archived original contractor: %s', async (archived) => {
        const data = TestBed.inject(CoinageDataService);
        const pending = new Subject<BaseResponseDTO>();
        const save = jest.spyOn(data, 'postDuplicateTransfer').mockReturnValue(pending);
        const navigate = jest.spyOn(TestBed.inject(NavigatorService), 'goTo').mockResolvedValue(true);
        const original = component.transfer;
        original.name = 'Shopping';
        original.description = 'Weekly shop';
        original.tags = [
            { id: 4, name: 'Direct', color: null, isDirect: true, isInherited: false },
            { id: 5, name: 'Inherited', color: null, isDirect: false, isInherited: true },
        ];
        original.items = [{ id: 6, itemName: 'Apples', unit: 'Units', amount: 1, unitPrice: 3, totalPrice: 3, setDiscount: 0, transferItemId: 7, tags: [] }];
        jest.spyOn(data, 'getCategoryList').mockReturnValue(of([{ id: original.categoryId, name: 'Groceries' }]));
        jest.spyOn(data, 'getContractorList').mockReturnValue(of(archived ? [] : [{ id: 1, name: 'Abc' }]));
        jest.spyOn(data, 'getAllAvailableAccounts').mockReturnValue(of([original.originAccount]));
        jest.spyOn(data, 'getAllItems').mockResolvedValue([]);

        const dialogPrototype = HTMLDialogElement.prototype;
        const showModal = Object.getOwnPropertyDescriptor(dialogPrototype, 'showModal');
        const close = Object.getOwnPropertyDescriptor(dialogPrototype, 'close');
        // jsdom does not implement native modal methods.
        Object.defineProperty(dialogPrototype, 'showModal', {
            configurable: true,
            value(this: HTMLDialogElement) {
                this.open = true;
            },
        });
        Object.defineProperty(dialogPrototype, 'close', {
            configurable: true,
            value(this: HTMLDialogElement) {
                this.open = false;
                this.dispatchEvent(new Event('close'));
            },
        });
        const page: HTMLElement = fixture.nativeElement;
        async function openDuplicate(): Promise<HTMLDialogElement> {
            [...page.querySelectorAll('button')].find((button) => button.textContent.trim() === 'Duplicate')!.click();
            fixture.detectChanges();
            await fixture.whenStable();
            fixture.detectChanges();
            await fixture.whenStable();
            return page.querySelector('dialog')!;
        }

        try {
            const first = await openDuplicate();
            expect(first.open).toBe(true);
            expect(first.dispatchEvent(new Event('cancel', { cancelable: true }))).toBe(true);
            expect(first.querySelector('h2')?.textContent).toBe('Duplicate transfer');
            expect(first.querySelector<HTMLInputElement>('#name')?.value).toBe('Shopping');
            expect(first.querySelector<HTMLInputElement>('#date')?.value).toBe('2021-05-16');
            expect(first.querySelector<HTMLTextAreaElement>('#description')?.value).toBe('Weekly shop');
            expect(first.querySelector('.item-name')?.textContent).toContain('Apples');
            expect(save).not.toHaveBeenCalled();

            const firstName = first.querySelector<HTMLInputElement>('#name')!;
            firstName.value = 'Discarded draft';
            firstName.dispatchEvent(new Event('input'));
            first.querySelector('header button')!.dispatchEvent(new MouseEvent('click'));
            fixture.detectChanges();
            expect(page.querySelector('dialog')).toBeNull();
            expect(save).not.toHaveBeenCalled();

            const dialog = await openDuplicate();
            const name = dialog.querySelector<HTMLInputElement>('#name')!;
            expect(name.value).toBe('Shopping');
            name.value = 'Edited copy';
            name.dispatchEvent(new Event('input'));
            fixture.detectChanges();
            const form = dialog.querySelector('form')!;
            const submit = dialog.querySelector<HTMLButtonElement>('button[type="submit"]')!;
            expect(submit.disabled).toBe(false);
            form.dispatchEvent(new Event('submit'));
            form.dispatchEvent(new Event('submit'));

            expect(save).toHaveBeenCalledTimes(1);
            expect(save).toHaveBeenCalledWith(
                original.id,
                expect.objectContaining({
                    id: undefined,
                    name: 'Edited copy',
                    amount: original.amount,
                    date: original.date,
                    contractorId: archived ? null : original.contractorId,
                    targetAccountId: null,
                    sourceEditedDate: original.editedDate,
                    tagIds: [4],
                    itemChanges: { addedItems: [], editedItems: [], removedItemIds: [] },
                }),
            );
            expect(original.name).toBe('Shopping');
            expect(dialog.dispatchEvent(new Event('cancel', { cancelable: true }))).toBe(false);
            expect(navigate).not.toHaveBeenCalled();

            pending.next({ insertedId: 19 });
            pending.complete();
            fixture.detectChanges();
            expect(page.querySelector('dialog')).toBeNull();
            expect(navigate).toHaveBeenCalledWith(CoinageRoutes.TransferDetailsPage.getUrl({ id: 19 }));
        } finally {
            if (showModal) Object.defineProperty(dialogPrototype, 'showModal', showModal);
            else Reflect.deleteProperty(dialogPrototype, 'showModal');
            if (close) Object.defineProperty(dialogPrototype, 'close', close);
            else Reflect.deleteProperty(dialogPrototype, 'close');
        }
    });

    it('validates decimal split amounts before posting', async () => {
        const split = jest.spyOn(TestBed.inject(CoinageDataService), 'postSplitTransaction').mockResolvedValue({});
        component.shouldShowSplit = true;
        fixture.detectChanges();
        await fixture.whenStable();
        const amount: HTMLInputElement = fixture.nativeElement.querySelector('#splitAmount');
        for (const text of ['', 'abc', '1.234', '1,2300000000000000000001', '-1', '123.10']) {
            amount.value = text;
            amount.dispatchEvent(new Event('input'));
            await fixture.whenStable();
            component.onClickSplitTransfer();
            expect(split).not.toHaveBeenCalled();
        }
        amount.value = '12,50';
        amount.dispatchEvent(new Event('input'));
        await fixture.whenStable();
        component.onClickSplitTransfer();
        expect(split).toHaveBeenCalledWith(component.transfer.id, expect.objectContaining({ amount: 12.5 }));
    });

    it('puts tags before the deprecated category and keeps the existing path visible', () => {
        component.transfer.categoryPath = [{ id: 2, name: 'Groceries' }];
        fixture.detectChanges();
        const details: HTMLElement = fixture.nativeElement.querySelector('dl');
        const labels = Array.from(details.querySelectorAll('dt'), (label) => label.textContent?.trim());
        expect(labels).toContain('Tags');
        expect(labels.indexOf('Tags')).toBeLessThan(labels.indexOf('Category (deprecated)'));
        expect(details.textContent).toContain('No tags');
        expect(details.textContent).toContain('Groceries');
    });

    it('shows a nonempty description under the details with line breaks intact', () => {
        component.transfer.name = 'Shopping';
        component.transfer.description = 'First line.\nSecond line.';
        fixture.detectChanges();
        const description: HTMLElement = fixture.nativeElement.querySelector('app-section[header="Description"] p');
        expect(description.textContent).toBe('First line.\nSecond line.');
        expect(description.classList.contains('whitespace-pre-wrap')).toBe(true);
        expect(fixture.nativeElement.textContent).toContain('Shopping');
        expect(fixture.nativeElement.querySelector('textarea')).toBeNull();
    });

    it.each([null, ''])('hides an empty description (%p)', (description) => {
        component.transfer.description = description;
        fixture.detectChanges();
        expect(fixture.nativeElement.querySelector('app-section[header="Description"]')).toBeNull();
    });

    it('shows created and edited dates below the transfer tables', () => {
        const metadata: HTMLParagraphElement | null = fixture.nativeElement.querySelector('p.mt-4');

        expect(metadata?.textContent).toContain('Created:');
        expect(metadata?.textContent).toContain('Last edited:');
        expect(Array.from(metadata?.querySelectorAll('time') ?? []).map((time) => time.getAttribute('datetime'))).toEqual([
            new Date('2021-05-16').toJSON(),
            new Date('2021-05-16').toJSON(),
        ]);
    });
});
