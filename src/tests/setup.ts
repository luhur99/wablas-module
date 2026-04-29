// Global test setup for the Wablas module test suite.
// Environment: node (all tests target server-side code — no DOM needed).

// Silence console output during tests unless a test explicitly spies on it.
// Remove or comment out these lines if you need to debug with console output.
global.console.info  = jest.fn()
global.console.debug = jest.fn()
global.console.warn  = jest.fn()
// Keep console.error visible so unexpected throws are obvious.

// Reset all mocks between tests so state never bleeds across.
beforeEach(() => {
  jest.clearAllMocks()
})
