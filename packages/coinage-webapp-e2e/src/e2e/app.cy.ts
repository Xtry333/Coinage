describe('Coinage appearance', () => {
    it('retains the draft when switching themes and persists Auto', () => {
        cy.viewport(390, 844);
        cy.intercept('POST', '/api/auth/forced-login', { token: null });
        cy.intercept('GET', '/api/**', { body: [] });
        cy.visit('/dashboard', { onBeforeLoad: (win) => win.localStorage.setItem('user.accessToken.s', 'ui-test') });
        cy.contains('h1', 'Dashboard');
        cy.get('header a[aria-label="Add Transfer"]').click();
        cy.get('form #name').type('Groceries');
        cy.contains('fieldset label', 'Dark').click();
        cy.get('html').should('have.class', 'dark');
        cy.contains('fieldset label', 'Light').click();
        cy.get('html').should('not.have.class', 'dark');
        cy.contains('fieldset label', 'Auto').click();
        cy.get('form #name').should('have.value', 'Groceries');
        cy.window().then((win) => expect(win.localStorage.getItem('coinage-theme')).to.equal('auto'));
        cy.reload();
        cy.get('input[name=theme][value=auto]').should('be.checked');
    });
});
