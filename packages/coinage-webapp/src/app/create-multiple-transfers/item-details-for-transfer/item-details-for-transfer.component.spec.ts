import { ComponentFixture, TestBed } from '@angular/core/testing';
import { NgSelectModule } from '@ng-select/ng-select';

import { ItemWithLastUsedPriceDTO } from '@app/interfaces';

import { NumberInputDirective } from '../../core/directives/number-input.directive';
import { AddItemsToTransferComponent } from './item-details-for-transfer.component';

describe('AddItemsToTransferComponent', () => {
    let component: AddItemsToTransferComponent;
    let fixture: ComponentFixture<AddItemsToTransferComponent>;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            imports: [NumberInputDirective, NgSelectModule],
            declarations: [AddItemsToTransferComponent],
        }).compileComponents();
    });

    beforeEach(() => {
        fixture = TestBed.createComponent(AddItemsToTransferComponent);
        component = fixture.componentInstance;
        fixture.detectChanges();
    });

    it('should create', () => {
        expect(component).toBeTruthy();
    });

    it('keeps focus/change calculator priorities with comma inputs and never calculates a cleared value as zero', async () => {
        component.allItems = [new ItemWithLastUsedPriceDTO(1, 'Milk', null, 3, 5)];
        component.selectedItemDetails = { id: 1, name: 'Milk', categoryId: 5, amount: 2, unitPrice: 3, totalPrice: 6, setDiscount: 0 };
        fixture.detectChanges();
        await fixture.whenStable();
        const amount: HTMLInputElement = fixture.nativeElement.querySelector('#amountInput');
        amount.dispatchEvent(new Event('focus'));
        amount.value = '4,5';
        amount.dispatchEvent(new Event('input'));
        amount.dispatchEvent(new Event('change'));
        await fixture.whenStable();
        expect(component.selectedItemDetails).toMatchObject({ amount: 4.5, unitPrice: 3, totalPrice: 13.5 });
        amount.value = '';
        amount.dispatchEvent(new Event('input'));
        amount.dispatchEvent(new Event('change'));
        await fixture.whenStable();
        expect(component.selectedItemDetails).toMatchObject({ amount: null, totalPrice: 13.5 });
        expect(component.valid).toBe(false);
        const added = jest.spyOn(component.itemAdded, 'emit');
        component.onClickAddNewItemToList();
        expect(added).not.toHaveBeenCalled();
    });

    it('does not infer a standardized price from retired item sizes without a selected package', () => {
        component.allItems = [new ItemWithLastUsedPriceDTO(1, 'Milk', null, 3, 5)];
        component.selectedItemDetails = { id: 1, name: 'Milk', categoryId: 5, amount: 2, unitPrice: 3, totalPrice: 6, setDiscount: 1 };
        expect(component.itemDetailsInfo).toBe('Milk, 2 x 3zł - 1zł => 5zł');
    });
});
