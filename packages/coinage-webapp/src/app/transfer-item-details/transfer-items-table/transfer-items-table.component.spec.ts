import { ComponentFixture, TestBed } from '@angular/core/testing';

import { Unit } from '@app/common-units';
import { ItemDetailsDTO, TransferWithItemDetailsDTO } from '@app/interfaces';

import { TransferItemsTableComponent } from './transfer-items-table.component';

describe('TransferTableComponent', () => {
    let component: TransferItemsTableComponent;
    let fixture: ComponentFixture<TransferItemsTableComponent>;

    beforeEach(async () => {
        await TestBed.configureTestingModule({
            declarations: [TransferItemsTableComponent],
        }).compileComponents();
    });

    beforeEach(() => {
        fixture = TestBed.createComponent(TransferItemsTableComponent);
        component = fixture.componentInstance;
        fixture.detectChanges();
    });

    it('should create', () => {
        expect(component).toBeTruthy();
    });

    it('shows variable unit prices to two decimal places and does not add kg to package counts', () => {
        const line = {
            transferId: 1,
            packagingId: 7,
            packagingName: 'Loose',
            packagingQuantityUnit: 'kg',
            packagingMeasurements: [],
            quantity: 0.42,
            unitPrice: 18,
        } as TransferWithItemDetailsDTO;
        expect(component.formatPackaging(line)).toBe('Loose · variable quantity · kg');
        expect(component.getStandardPrice(line)).toBe('18.000 zł/kg');
        component.transfersWithItem = [line, { quantity: 2, unitPrice: 3 } as TransferWithItemDetailsDTO];
        expect(component.quantitySummary).toBe('0.42 kg · 2');
        expect(component.averageQuantity).toBe('—');

        fixture.componentRef.setInput('transfersWithItem', [line]);
        fixture.detectChanges();
        const cells: NodeListOf<HTMLTableCellElement> = fixture.nativeElement.querySelectorAll('tbody tr:first-child td');
        expect(cells[3].textContent?.replace(/\s+/g, ' ').trim()).toBe('18,00 zł /kg');
    });

    it.each([null, 7])('does not infer a legacy size for packaging selection %p with unknown contents', (packagingId) => {
        component.item = { container: { size: 500, unit: Unit.ML } } as ItemDetailsDTO;
        const line = { packagingId, unitPrice: 12 } as TransferWithItemDetailsDTO;
        expect(component.getStandardPrice(line)).toBe('—');
    });

    it('uses declared total measurements without falling back to deprecated item sizes', () => {
        component.item = { container: { size: 500, unit: Unit.ML } } as ItemDetailsDTO;
        expect(
            component.getStandardPrice({
                packagingId: 7,
                unitPrice: 48,
                packagingMeasurements: [{ kind: 'volume', value: 6, unit: 'l' }],
            } as TransferWithItemDetailsDTO),
        ).toBe('8.000 zł/L');
        expect(component.getStandardPrice({ unitPrice: 12 } as TransferWithItemDetailsDTO)).toBe('—');
    });

    it('shows coverage and energy package rates instead of assuming every package is measured in kg/l', () => {
        const line = {
            unitPrice: 72,
            packagingName: 'Tile box',
            packagingMeasurements: [{ kind: 'coverage', value: 1.44, unit: 'm2' }],
        } as TransferWithItemDetailsDTO;
        expect(component.formatPackaging(line)).toBe('Tile box · 1.44 m²');
        expect(component.getStandardPrice(line)).toBe('50.000 zł/m²');
        expect(
            component.getStandardPrice({
                unitPrice: 12,
                packagingMeasurements: [{ kind: 'energy', value: 2, unit: 'kwh' }],
            } as TransferWithItemDetailsDTO),
        ).toBe('6.000 zł/kWh');
    });
});
