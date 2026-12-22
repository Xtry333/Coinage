describe('Responsive transfers', () => {
    it('groups entire periods, collapses rows and preserves the mode on later pages', () => {
        const rows = ['2026-01-03', '2025-12-30', '2025-12-21'].map((date, i) => ({
            id: i + 1,
            name: 'Shopping ' + i,
            amount: 10,
            type: 'OUTCOME',
            currency: 'PLN',
            date,
            categoryName: 'Groceries',
            originAccountName: 'Cash',
            tags: [],
        }));
        cy.intercept('POST', '/api/auth/forced-login', { token: null });
        cy.intercept('GET', '/api/**', { body: [] });
        cy.intercept('POST', '/api/transfers/all', (req) => {
            req.reply({
                transfers: req.body.page === 2 ? [{ ...rows[2], date: '2025-10-10' }] : rows,
                totalCount: 150,
                pageCount: req.body.groupBy ? 2 : undefined,
            });
        }).as('transfers');
        cy.viewport(390, 844);
        cy.visit('/transfers', {
            onBeforeLoad: (win) => {
                win.localStorage.clear();
                win.localStorage.setItem('user.accessToken.s', 'group-test');
            },
        });
        cy.wait('@transfers');
        cy.contains('fieldset label', 'Month').click();
        cy.wait('@transfers').its('request.body.groupBy').should('equal', 'month');
        cy.get('.period').should('have.length', 2);
        cy.get('.period button').last().click();
        cy.get('.transfer-row').should('have.length', 1);
        cy.get('#bulkEditModeCheckbox').check();
        cy.get('.transfer-row').should('have.length', 3);
        cy.get('#bulkEditModeCheckbox').uncheck();
        cy.contains('fieldset label', 'Week').click();
        cy.wait('@transfers').its('request.body.groupBy').should('equal', 'week');
        cy.get('.period .count').first().should('contain.text', '2 transfers');
        cy.get('app-pagination').first().contains('button', '2').click();
        cy.wait('@transfers').its('request.body').should('include', { groupBy: 'week', page: 2 });
        cy.get('.transfer-row').should('have.length', 1);
        cy.contains('fieldset label', 'Combined').click();
        cy.wait('@transfers').its('request.body').should('not.have.property', 'groupBy');
        cy.get('.period').should('not.exist');
        cy.get('.transfer-row').should('have.length', 3);
    });

    it('keeps filters, bulk selection and details available across sizes', () => {
        const name = 'Weekly shopping';
        const transfer = {
            id: 42,
            name,
            amount: 125.1,
            type: 'OUTCOME',
            currency: 'PLN',
            date: '2026-12-01',
            categoryId: 1,
            categoryName: 'Groceries',
            originAccountName: 'Cash',
            originAccountId: 1,
            contractorName: 'Market',
            contractorId: 1,
            tags: [{ id: 1, name: 'Holiday', color: null }],
        };
        cy.intercept('POST', '/api/auth/forced-login', { token: null });
        cy.intercept('GET', '/api/**', { body: [] });
        cy.intercept('POST', '/api/transfers/all', { transfers: [transfer], totalCount: 1 }).as('list');
        cy.viewport(320, 800);
        cy.visit('/transfers', {
            onBeforeLoad: (win) => {
                win.localStorage.clear();
                win.localStorage.setItem('user.accessToken.s', 'table-test');
            },
        });
        cy.wait('@list');
        cy.get('button[aria-label="Open Name filter"]').click();
        cy.get('.filter-popup input').type('Weekly');
        cy.contains('.filter-popup button', 'Apply').click();
        cy.wait('@list').its('request.body.name').should('equal', 'Weekly');
        cy.get('#bulkEditModeCheckbox').check();
        cy.get('td.select input').check();
        cy.contains('1 transfer selected');
        cy.get('.transfer-row .amount').should('contain.text', '125,10');
        cy.get('.transfer-row .tags').should('contain.text', 'Holiday');
        cy.document().then((doc) => expect(doc.documentElement.scrollWidth).to.be.at.most(320));
        cy.viewport(1440, 980);
        cy.get('td.select input').should('be.checked');
        cy.get('#bulkEditModeCheckbox').uncheck();
        cy.contains('.transfer-row a', name).should('have.attr', 'href', '/transfer/details/42');
    });
});
