describe('Transfer dialog dropdowns', () => {
    const date = '2026-11-20';
    const cash = { id: 1, name: 'Cash', currency: { symbol: 'PLN' } };
    const savings = { id: 2, name: 'Savings', currency: { symbol: 'EUR' } };
    const groceries = { id: 8, name: 'Groceries' };
    const market = { id: 5, name: 'Market' };
    const bakery = { id: 6, name: 'Bakery' };

    beforeEach(() => {
        cy.intercept('POST', '/api/auth/forced-login', { token: null });
        cy.intercept('GET', '/api/jobs/queue', { activeCount: 0 });
        cy.intercept('GET', '/api/account/all', { body: [cash, savings] });
        cy.intercept('GET', '/api/contractor/list', { body: [market, bakery] });
        cy.intercept('GET', '/api/category/list', { body: [groceries, { id: 9, name: 'Household' }] });
        cy.intercept('GET', '/api/tags', { body: [] });
    });

    function visit(path: string): void {
        cy.visit(path, { onBeforeLoad: (window) => window.localStorage.setItem('user.accessToken.s', 'dialog-test') });
    }

    it('can select a contractor and click Cancel with a dropdown open in the duplicate dialog', () => {
        cy.intercept('GET', '/api/transfer/42/details', {
            id: 42,
            name: 'Weekly shopping',
            amount: 24.44,
            date,
            createdDate: date,
            editedDate: date,
            type: 'OUTCOME',
            categoryId: groceries.id,
            categoryPath: [groceries],
            originAccount: cash,
            targetAccount: { id: 17, name: 'Contractor account' },
            contractorId: market.id,
            otherTransfers: [],
            items: [],
            tags: [],
        });
        visit('/transfer/details/42');
        cy.contains('app-transfer-details button', 'Duplicate').click();

        cy.get('dialog[open] #contractor').click();
        cy.contains('dialog[open] [role="option"]', 'Bakery').click();
        cy.get('dialog[open] ng-select[name="contractor"]').should('contain.text', 'Bakery');

        cy.get('dialog[open] #contractor').click();
        cy.contains('dialog[open] button', 'Cancel').click();
        cy.get('dialog[open]').should('not.exist');
    });

    it('can select a payment account, contractor, category and merge target in Quick Add', () => {
        cy.viewport(390, 844);
        cy.intercept('GET', '/api/item/42', {
            id: 42,
            itemName: 'Apples',
            categoryId: groceries.id,
            categoryName: groceries.name,
            createdDate: date,
            editedDate: date,
            transfersWithItems: [],
            tags: [],
        });
        cy.intercept('GET', '/api/items/42/packaging', { body: [] });
        cy.intercept({ method: 'GET', pathname: '/api/transfer/merge-targets' }, {
            body: [{ id: 43, name: 'Weekly shopping', amount: 24.44, contractorId: market.id, contractorName: market.name, currencySymbol: 'PLN' }],
        });
        visit('/item/details/42');
        cy.contains('button', '+ Add transfer').click();

        cy.get('dialog[open] #quick-transfer-account').click();
        cy.contains('dialog[open] [role="option"]', 'Cash · PLN').click();
        cy.get('dialog[open] ng-select[name="account"]').should('contain.text', 'Cash · PLN');

        cy.get('dialog[open] #quick-transfer-contractor').type('Bake');
        cy.contains('dialog[open] [role="option"]', 'Bakery').click();
        cy.get('dialog[open] ng-select[name="contractor"]').should('contain.text', 'Bakery');

        cy.contains('dialog[open] summary', 'Additional details').click();
        cy.get('dialog[open] #quick-transfer-category').click();
        cy.contains('dialog[open] [role="option"]', 'Household').click();
        cy.get('dialog[open] ng-select[name="category"]').should('contain.text', 'Household');

        cy.get('dialog[open] #quick-transfer-merge').click();
        cy.contains('dialog[open] [role="option"]', 'Weekly shopping · Market · 24.44 PLN').click();
        cy.get('dialog[open] ng-select[name="mergeTarget"]').should('contain.text', 'Weekly shopping · Market · 24.44 PLN');
        cy.get('dialog[open] [title="Save to a new transfer"]').click();
        cy.get('dialog[open] ng-select[name="mergeTarget"]').should('contain.text', 'New transfer');
        cy.get('dialog[open] ng-select[name="contractor"]').should('contain.text', 'Bakery');
    });
});
