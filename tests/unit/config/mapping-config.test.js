const mappingConfig = require('../../../src/config/mapping-config');

describe('mapping-config', () => {
  test('exposes a mappings object with properties and dynamic templates', () => {
    expect(mappingConfig).toHaveProperty('mappings');
    expect(mappingConfig.mappings).toHaveProperty('properties');
    expect(Array.isArray(mappingConfig.mappings.dynamic_templates)).toBe(true);
  });

  test('maps known date fields with strict_date_optional_time format', () => {
    const timeStarted =
      mappingConfig.mappings.properties.execution.properties.meta_data
        .properties.time_started;

    expect(timeStarted).toEqual({
      type: 'date',
      format: 'strict_date_optional_time',
    });
  });

  test('maps strings to wildcard via dynamic template', () => {
    const template = mappingConfig.mappings.dynamic_templates[0];

    expect(template.string_as_wildcard).toEqual({
      match_mapping_type: 'string',
      mapping: { type: 'wildcard' },
    });
  });

  test('maps numeric user input fields as long', () => {
    const props =
      mappingConfig.mappings.properties.execution_user_input.properties;

    expect(props.reference_procedure_version.type).toBe('long');
    expect(props.duration.type).toBe('long');
    expect(props.timeout.type).toBe('long');
    expect(props.lookback.type).toBe('long');
  });
});
