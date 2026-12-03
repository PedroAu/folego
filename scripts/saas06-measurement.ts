import {
  PROTOCOL_SCHEMA_VERSION,
  isSafeLocalRelativePath,
  refuse,
  validateProposedProtocol,
  type ContractDescription,
  type ContractRefusal,
  type ParsedCommand,
  type ProtocolValidation,
} from './saas06-measurement/contracts.ts';

const VALUE_FLAGS = new Set(['protocol', 'run-dir']);
const BOOLEAN_FLAGS = new Set(['json', 'synthetic']);

function parseFlags(values: readonly string[]): Readonly<Record<string, string | true>> | ContractRefusal {
  const flags: Record<string, string | true> = {};
  for (let index = 0; index < values.length; index += 1) {
    const token = values[index];
    if (!token?.startsWith('--')) return refuse('COMMAND_INVALID', 'Use somente flags nomeadas.');
    const key = token.slice(2);
    if (key in flags) return refuse('COMMAND_INVALID', 'Flags duplicadas não são aceitas.');
    if (BOOLEAN_FLAGS.has(key)) flags[key] = true;
    else if (VALUE_FLAGS.has(key)) {
      const next = values[index + 1];
      if (!next || next.startsWith('--') || !isSafeLocalRelativePath(next)) return refuse('REMOTE_INPUT_REJECTED', 'Informe um caminho local relativo seguro.');
      flags[key] = next;
      index += 1;
    } else return refuse('COMMAND_INVALID', 'Comando ou flag fora do contrato.');
  }
  return Object.freeze(flags);
}

function isRefusal(value: Readonly<Record<string, string | true>> | ContractRefusal): value is ContractRefusal {
  return 'kind' in value;
}

export function parseMeasurementCommand(argv: readonly string[]): ParsedCommand | ContractRefusal {
  const [name, ...rawFlags] = argv;
  if (!name || !['describe', 'validate-protocol', 'run-local', 'summarize'].includes(name)) return refuse('COMMAND_INVALID', 'Comando fora do contrato M1 proposto.');
  const parsed = parseFlags(rawFlags);
  if (isRefusal(parsed)) return parsed;
  if (parsed.json !== true) return refuse('COMMAND_INVALID', 'A saída JSON explícita é obrigatória.');
  if (name === 'describe' && Object.keys(parsed).length === 1) return { name, json: true };
  if (name === 'validate-protocol' && typeof parsed.protocol === 'string' && Object.keys(parsed).length === 2) return { name, json: true, protocolPath: parsed.protocol };
  if (name === 'run-local' && parsed.synthetic === true && typeof parsed.protocol === 'string' && typeof parsed['run-dir'] === 'string' && Object.keys(parsed).length === 4) {
    return { name, json: true, synthetic: true, protocolPath: parsed.protocol, runDir: parsed['run-dir'] };
  }
  if (name === 'summarize' && typeof parsed['run-dir'] === 'string' && Object.keys(parsed).length === 2) return { name, json: true, runDir: parsed['run-dir'] };
  return refuse('COMMAND_INVALID', 'As flags não correspondem ao contrato do comando.');
}

export function describeMeasurementContract(): ContractDescription {
  return Object.freeze({
    kind: 'description',
    schema_version: PROTOCOL_SCHEMA_VERSION,
    story: 'SAAS-06-D08-M0',
    prepared_gate: 'M0',
    future_gate: 'M1',
    state: 'not_measured',
    executable: false,
  });
}

export function validateMeasurementProtocol(value: unknown): ProtocolValidation {
  return validateProposedProtocol(value);
}

export function dispatchPreparedCommand(command: ParsedCommand, loadedProtocol?: unknown): ContractDescription | ProtocolValidation | ContractRefusal {
  if (command.name === 'describe') return describeMeasurementContract();
  if (command.name === 'validate-protocol') {
    if (loadedProtocol === undefined) return refuse('PROTOCOL_INVALID', 'O protocolo deve ser fornecido por um loader futuro explicitamente injetado.');
    return validateMeasurementProtocol(loadedProtocol);
  }
  return refuse('M0_SOURCE_ONLY', 'M0 preparou fontes; execução e leitura operacional exigem autorização M1 externa vinculada aos bytes.');
}

