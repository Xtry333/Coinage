import { afterRenderEffect, ChangeDetectionStrategy, Component, inject, Input, viewChild } from '@angular/core';
import { ChartDataset, ChartOptions, ChartType } from 'chart.js';
import { BaseChartDirective } from 'ng2-charts';
import { AppearanceService } from '../../core/appearance.service';

export const enum CoinageChartType {
    Bar = 'bar',
    Line = 'line',
    Pie = 'pie',
}

@Component({
    selector: 'app-chart[datasets][labels]',
    templateUrl: './chart.component.html',
    styleUrls: ['./chart.component.scss'],
    changeDetection: ChangeDetectionStrategy.Eager,
    standalone: false,
})
export class ChartComponent {
    @Input() public showLegend = true;
    @Input() public header?: string;
    @Input() public datasets!: ChartDataset[];
    @Input() public labels!: string[];
    @Input() public type: CoinageChartType = CoinageChartType.Line;
    @Input() public options: ChartOptions = {
        responsive: true,
        elements: {
            line: {
                tension: 0.3,
            },
        },
    };

    private readonly appearance = inject(AppearanceService);
    private readonly canvas = viewChild(BaseChartDirective);

    public constructor() {
        afterRenderEffect(() => {
            this.appearance.palette();
            const chart = this.canvas()?.chart;
            if (!chart) return;
            const style = getComputedStyle(document.documentElement);
            const color = (key: string) => style.getPropertyValue('--cg-' + key).trim();
            const ink = color('ink');
            chart.data.datasets.forEach((dataset) => {
                const key = dataset.label === 'Outcomes' ? 'expense' : dataset.label === 'Incomes' ? 'income' : dataset.label === 'Balance' ? 'ink' : null;
                if (key) {
                    dataset.backgroundColor = dataset.borderColor = color(key);
                    if (dataset.type === 'line') dataset.pointBackgroundColor = dataset.pointBorderColor = color(key);
                }
            });
            for (const axis of Object.values(chart.options.scales ?? {}) as {
                ticks?: { color: string };
                grid?: { color: string };
                border?: { color: string };
            }[]) {
                if (axis?.ticks) axis.ticks.color = color('muted');
                if (axis?.grid) axis.grid.color = color('line');
                if (axis?.border) axis.border.color = color('line');
            }
            const plugins = chart.options.plugins;
            if (plugins?.legend?.labels) plugins.legend.labels.color = ink;
            if (plugins?.tooltip) Object.assign(plugins.tooltip, { backgroundColor: ink, titleColor: color('panel'), bodyColor: color('panel') });
            chart.update('none');
        });
    }

    public get chartType(): ChartType {
        return this.type;
    }
}
