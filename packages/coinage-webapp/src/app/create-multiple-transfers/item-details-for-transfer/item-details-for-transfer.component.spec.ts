import { ComponentFixture, TestBed } from '@angular/core/testing';

import { ItemWithLastUsedPriceDTO } from '@app/interfaces';

import { AddItemsToTransferComponent } from './item-details-for-transfer.component';

describe('AddItemsToTransferComponent', () => {
    let component: AddItemsToTransferComponent;
    let fixture: ComponentFixture<AddItemsToTransferComponent>;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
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

    it('does not infer a standardized price from retired item sizes without a selected package', () => {
        component.allItems = [new ItemWithLastUsedPriceDTO(1, 'Milk', 500, 'ml', null, 3, 5)];
        component.selectedItemDetails = { id: 1, name: 'Milk', categoryId: 5, amount: 2, unitPrice: 3, totalPrice: 6, setDiscount: 1 };
        expect(component.itemDetailsInfo).toBe('Milk, 2 x 3zł - 1zł => 5zł');
    });
});
