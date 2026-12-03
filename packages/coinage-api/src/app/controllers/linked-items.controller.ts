import { Body, Controller, Delete, Get, HttpCode, Param, ParseIntPipe, Post, Put, UseGuards } from '@nestjs/common';

import { ItemLinkRuleInput, LinkedItemPreviewRequest } from '@app/interfaces';

import { AuthGuard } from '../services/auth.guard';
import { LinkedItemsService } from '../services/linked-items.service';

@UseGuards(AuthGuard)
@Controller()
export class LinkedItemsController {
    public constructor(private readonly linkedItems: LinkedItemsService) {}

    @Get('items/:itemId/linked-item-rules')
    public list(@Param('itemId', ParseIntPipe) itemId: number) {
        return this.linkedItems.list(itemId);
    }

    @Get('items/:itemId/linked-item-rules/as-companion')
    public listAsCompanion(@Param('itemId', ParseIntPipe) itemId: number) {
        return this.linkedItems.list(itemId, true);
    }

    @Post('items/:itemId/linked-item-rules')
    public create(@Param('itemId', ParseIntPipe) itemId: number, @Body() input: ItemLinkRuleInput) {
        return this.linkedItems.save(itemId, input);
    }

    @Put('items/:itemId/linked-item-rules/:id')
    public replace(@Param('itemId', ParseIntPipe) itemId: number, @Param('id', ParseIntPipe) id: number, @Body() input: ItemLinkRuleInput) {
        return this.linkedItems.save(itemId, input, id);
    }

    @Delete('items/:itemId/linked-item-rules/:id')
    @HttpCode(204)
    public delete(@Param('itemId', ParseIntPipe) itemId: number, @Param('id', ParseIntPipe) id: number) {
        return this.linkedItems.delete(itemId, id);
    }

    @Get('linked-items/currencies')
    public currencies() {
        return this.linkedItems.currencies();
    }

    @Post('linked-items/preview')
    @HttpCode(200)
    public preview(@Body() request: LinkedItemPreviewRequest) {
        return this.linkedItems.preview(request);
    }
}
