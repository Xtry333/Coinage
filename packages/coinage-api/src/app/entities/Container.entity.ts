import { Column, Entity, PrimaryGeneratedColumn } from 'typeorm';

@Entity()
export class Container {
    @PrimaryGeneratedColumn()
    public id!: number;

    @Column({ type: 'varchar', length: 64, nullable: true })
    public name!: string | null;
}
