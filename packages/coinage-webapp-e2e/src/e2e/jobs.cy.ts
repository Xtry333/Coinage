describe('Background jobs', () => {
    it('shows cancellation until the authoritative job is terminal and offers checkpoint retry', () => {
        const id = '97c49cfc-26d1-4279-ba29-4dd29b95025d';
        let status = 'RUNNING';
        cy.intercept('POST', '/api/auth/forced-login', { token: null });
        for (const path of ['category/list', 'contractor/list', 'account/all', 'tags']) cy.intercept('GET', `/api/${path}`, { body: [] });
        cy.intercept('GET', '/api/jobs/queue', (req) =>
            req.reply({ activeCount: status === 'CANCELLED' ? 0 : 1, enabled: true, paused: false, concurrency: 1, canManage: false, blockedProviders: [] }),
        );
        cy.intercept('GET', '/api/jobs', (req) =>
            req.reply({
                jobs: [
                    {
                        id,
                        targetId: 4,
                        stage: 'MATCHING',
                        status,
                        provider: 'ollama',
                        model: 'test',
                        totalUnits: 3,
                        completedUnits: 1,
                        attemptCount: 1,
                        maxAttempts: 3,
                        calls: 1,
                        budget: 20,
                        createdAt: '2026-12-01T10:00:00Z',
                        startedAt: '2026-12-01T10:01:00Z',
                    },
                ],
                nextCursor: null,
            }),
        );
        cy.intercept('POST', `/api/jobs/${id}/cancel`, (req) => {
            status = 'CANCELLING';
            req.reply({ statusCode: 202, body: { id, status } });
        });
        cy.visit('/jobs', { onBeforeLoad: (win) => win.localStorage.setItem('user.accessToken.s', 'job-test') });
        cy.contains('article', 'Receipt #4').contains('button', 'Cancel').click();
        cy.contains('article', 'CANCELLING').contains('button', 'Cancel').should('be.disabled');
        cy.then(() => {
            status = 'CANCELLED';
        });
        cy.contains('article', 'CANCELLED', { timeout: 10000 }).contains('button', 'Resume from checkpoint').should('be.enabled');
        cy.contains('button', 'Pause and cancel all').should('not.exist');
    });
});
