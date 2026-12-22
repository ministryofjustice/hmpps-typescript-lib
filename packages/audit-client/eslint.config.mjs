import hmppsConfig from '@ministryofjustice/eslint-config-hmpps'

// schema is the hmpps-audit-schema submodule, which has its own lint setup
export default hmppsConfig({ extraIgnorePaths: ['schema/'] })
