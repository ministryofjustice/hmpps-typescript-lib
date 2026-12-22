// eslint-disable-next-line import/no-relative-packages
import rootConfig from '../../jest.config.mjs'

// schema is the hmpps-audit-schema submodule, which runs its own test
export default { ...rootConfig, testPathIgnorePatterns: ['/node_modules/', '<rootDir>/schema/'] }
