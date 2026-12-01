import { Check, Column, Entity, JoinColumn, JoinTable, ManyToMany, ManyToOne, OneToMany, PrimaryGeneratedColumn } from 'typeorm';

import { Account } from './Account.entity';
import { Category } from './Category.entity';
import { Contractor } from './Contractor.entity';
import { Currency } from './Currency.entity';
import { Receipt } from './Receipt.entity';
import { Schedule } from './Schedule.entity';
import { Tag } from './Tag.entity';
import { TransferItem } from './TransferItem.entity';
import { DateTransformer, DateTransformerType } from './transformers/date.transformer';
import { DecimalToNumberTransformer } from './transformers/decimal-to-number.transformer';
import { User } from './User.entity';
import { WithDateEntity } from './WithDate.partialEntity';

export enum TransferTypeEnum {
    INCOME = 'INCOME',
    OUTCOME = 'OUTCOME',
    INTERNAL = 'INTERNAL',
}

@Entity()
@Check('ck_transfer_amount_nonnegative', '"amount" >= 0')
export class Transfer extends WithDateEntity {
    public constructor() {
        super();
        this.metadata = {};
    }

    @PrimaryGeneratedColumn()
    public id!: number;

    @Column({ name: 'name', type: 'text', nullable: false })
    public name!: string;

    @Column({ type: 'text', nullable: true })
    public description: string | null = null;

    @Column({ name: 'amount', type: 'decimal', precision: 20, scale: 2, default: 0, nullable: false, transformer: new DecimalToNumberTransformer() })
    public amount!: number;

    @ManyToOne(() => Currency, { eager: true, nullable: false, onUpdate: 'RESTRICT', onDelete: 'RESTRICT' })
    @JoinColumn({ name: 'currency_symbol' })
    public currency!: Currency;

    @Column({
        name: 'date',
        type: 'date',
        nullable: false,
        transformer: new DateTransformer(DateTransformerType.DATE),
    })
    public date!: Date;

    @Column({
        name: 'accounting_date',
        type: 'date',
        nullable: true,
        transformer: new DateTransformer(DateTransformerType.DATE),
    })
    public accountingDate!: Date | null;

    @Column({ name: 'category_id', nullable: false })
    public categoryId!: number;

    @ManyToOne(() => Category, { eager: true, onUpdate: 'CASCADE', onDelete: 'RESTRICT' })
    @JoinColumn({ name: 'category_id' })
    public category!: Category;

    @Column({ name: 'contractor_id', nullable: true })
    public contractorId!: number | null;

    @ManyToOne(() => Contractor, { eager: true, onUpdate: 'CASCADE', onDelete: 'SET NULL' })
    @JoinColumn({ name: 'contractor_id' })
    public contractor!: Contractor | null;

    @Column({ name: 'owner_user_id', nullable: true })
    public ownerUserId!: number | null;

    @ManyToOne(() => User, { eager: true, onUpdate: 'CASCADE', onDelete: 'RESTRICT' })
    @JoinColumn({ name: 'owner_user_id' })
    public ownerUser!: User | null;

    @Column({ name: 'receipt_id', nullable: true })
    public receiptId!: number | null;

    @ManyToOne(() => Receipt, { eager: false, onUpdate: 'CASCADE', onDelete: 'SET NULL' })
    @JoinColumn({ name: 'receipt_id' })
    public receipt!: Promise<Receipt | null>;

    @Column({ type: 'varchar', length: 10, default: 'OUTCOME', nullable: false })
    public type!: TransferTypeEnum;

    @Column({ name: 'schedule_id', nullable: true })
    public scheduleId!: number | null;

    @ManyToOne(() => Schedule, { eager: false, onUpdate: 'CASCADE', onDelete: 'SET NULL' })
    @JoinColumn({ name: 'schedule_id' })
    public schedule!: Promise<Schedule | null>;

    @Column({ name: 'origin_account_id', nullable: false })
    public originAccountId!: number;

    @ManyToOne(() => Account, { eager: true, onUpdate: 'CASCADE', onDelete: 'RESTRICT' })
    @JoinColumn({ name: 'origin_account_id' })
    public originAccount!: Account;

    @Column({ name: 'target_account_id', nullable: false })
    public targetAccountId!: number | null;

    @ManyToOne(() => Account, { eager: true, nullable: true, onUpdate: 'CASCADE', onDelete: 'RESTRICT' })
    @JoinColumn({ name: 'target_account_id' })
    public targetAccount!: Account | null;

    @Column({ type: 'boolean', nullable: false, default: false })
    public isEthereal!: boolean;

    @Column({ type: 'boolean', nullable: false, default: false })
    public isFlagged!: boolean;

    @Column({ type: 'jsonb', nullable: false, default: '{}' })
    public metadata!: TransferMetadata & { [key: string]: string | number | undefined };

    @OneToMany(() => TransferItem, (transferItem) => transferItem.transfer, { eager: true, cascade: ['insert'] })
    public transferItems!: TransferItem[];

    /** Only direct assignments. Inherited item tags must never be persisted here. */
    @ManyToMany(() => Tag, (tag) => tag.transfers, { eager: true, onDelete: 'CASCADE', onUpdate: 'CASCADE' })
    @JoinTable({
        name: 'transfer_tag',
        joinColumn: { name: 'transfer_id', referencedColumnName: 'id' },
        inverseJoinColumn: { name: 'tag_id', referencedColumnName: 'id' },
    })
    public tags!: Tag[];
}

interface TransferMetadata {
    location?: string;
    unitPrice?: number;
    redundedBy?: number;
    refundTargetId?: number;
    subject?: string;
    subjectDate?: string;
    otherTransferId?: number;
    targetDate?: string;
}

// export enum TransferTypeEnum {
//     INCOME = 'INCOME',
//     OUTCOME = 'OUTCOME',
// }
