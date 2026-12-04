import {Test, Testplan} from './run';

export interface IBuildSelectFields {
  model: string;
  board: string;
  milestone: string;
  build: string;
  pool: string;
  dims?: IDims;
}

export type DimKey = 'dut_name' | 'label-servo_state';

export type IDims = {
  [K in DimKey]?: string;
};

export const defaultBuildSelectFields: IBuildSelectFields = {
  model: '',
  board: '',
  milestone: '',
  build: '',
  pool: '',
};

export interface IPVSFields {
  bugID: string;
}

export const defaultStorageQualFields: IPVSFields = {
  bugID: '',
};

export interface IQualificationsFields extends IPVSFields {
  dlmSkuID: string;
  isIncrementalRun: boolean;
  suite: string;
}

export const defaultQualificationsFields: IQualificationsFields = {
  bugID: '',
  suite: '',
  dlmSkuID: '',
  isIncrementalRun: false,
};

export type NumberKeys =
  | 'maxInShard'
  | 'ctpTimeout'
  | 'trTimeout'
  | 'nShards'
  | 'maxRetries';
export type StringKeys = 'retryFailureType';
export type BooleanKeys =
  | 'cft'
  | 'trv2'
  | 'uploadToCpcon'
  | 'extraTestFilter'
  | 'editTopology'
  | 'servoRequired'
  | 'testArgs'
  | 'skipBootPrerequisite'
  | 'useSignedImage'
  | 'useTestRamdisk'
  | 'useSatlabCache'
  | 'prefetch'
  | 'primaryAbiOnly';

export type ICustomSettings = {
  [K in NumberKeys]?: number;
} & {
  [K in StringKeys]?: string;
} & {
  [K in BooleanKeys]?: boolean;
};

export const MAX_RETRIES_LIMIT = 3;

export type RetryFailureTypeOption = 'all' | 'provision' | 'infra' | 'test';

export const RETRY_FAILURE_TYPE_OPTIONS: {
  value: RetryFailureTypeOption;
  label: string;
}[] = [
  {value: 'all', label: 'All'},
  {value: 'provision', label: 'Provision'},
  {value: 'infra', label: 'Infra'},
  {value: 'test', label: 'Test'},
];

export const MAX_RETRIES_DESCRIPTION =
  'Maximum number of times CTP retries a failed test run, 0-3 (CTPv2 currently caps retries at 1)';

export const RETRY_FAILURE_TYPE_DESCRIPTION =
  "Failure types that CTP retries. Leave unchecked to keep the test plan's value (or retry all if unset). Selecting options replaces the test plan's value. Requires Max retries > 0.";

export function isValidMaxRetries(value: number | null | undefined): boolean {
  if (value === null || value === undefined || Number.isNaN(value)) {
    return true;
  }
  return Number.isInteger(value) && value >= 0 && value <= MAX_RETRIES_LIMIT;
}

export function normalizeMaxRetries(value: number | null | undefined): number {
  if (
    value === null ||
    value === undefined ||
    Number.isNaN(value) ||
    !Number.isInteger(value) ||
    value <= 0 ||
    value > MAX_RETRIES_LIMIT
  ) {
    return 0;
  }
  return value;
}

export function toggleRetryFailureType(
  current: RetryFailureTypeOption[],
  option: RetryFailureTypeOption,
  checked: boolean
): RetryFailureTypeOption[] {
  if (!checked) {
    return current.filter(v => v !== option);
  }
  if (option === 'all') {
    return ['all'];
  }
  const withoutAll = current.filter(v => v !== 'all' && v !== option);
  return [...withoutAll, option];
}

export function parseRetryFailureType(
  value: string | undefined
): RetryFailureTypeOption[] {
  if (!value) {
    return [];
  }
  const allowed = new Set<string>(RETRY_FAILURE_TYPE_OPTIONS.map(o => o.value));
  const result: RetryFailureTypeOption[] = [];
  for (const part of value.split(',')) {
    const normalized = part.trim().toLowerCase();
    if (
      allowed.has(normalized) &&
      !result.includes(normalized as RetryFailureTypeOption)
    ) {
      result.push(normalized as RetryFailureTypeOption);
    }
  }
  return result.includes('all') ? ['all'] : result;
}

export function formatRetryFailureType(
  values: RetryFailureTypeOption[] | undefined
): string {
  if (!values || values.length === 0) {
    return '';
  }
  return values.includes('all') ? 'all' : values.join(',');
}

export type OS = 'chromeos' | 'android';

type ChromeOSProvisionFields = {
  board: string;
  model: string;
  pool: string;
  milestone: string;
  build: string;
  hostname: string;
};

type AndroidProvisionFields = {
  board: string;
  model: string;
  pool: string;
  targetType: string;
  build: string;
  hostname: string;
};

export type ProvisionFields = {
  os: OS;
} & ChromeOSProvisionFields &
  AndroidProvisionFields;

export const defaultProvisionFields: ProvisionFields = {
  os: 'chromeos',
  board: '',
  model: '',
  pool: '',
  hostname: '',
  milestone: '',
  build: '',
  targetType: '',
};

export type SettingKey =
  | NumberKeys
  | StringKeys
  | BooleanKeys
  | 'shardingMode'
  | 'default';

export type SettingFormat =
  | 'inputBox'
  | 'singleChoice'
  | 'checkbox'
  | 'multiCheckbox'
  | 'none';

interface BaseSetting {
  key: SettingKey;
  label: string;
  format: SettingFormat;
  description?: string;
}

export interface InputBoxSetting extends BaseSetting {
  key: NumberKeys;
  format: 'inputBox';
  min?: number;
  max?: number;
  step?: number;
  state: {
    value: number | null;
    disabled: boolean;
  };
  description?: string;
  // validator accepts number or null, and returns error message
  validator?: (value: number | null) => string;
}

export interface DefaultSetting extends BaseSetting {
  key: 'default';
  format: 'none';
  state: {
    value: number | null;
    disabled: boolean;
  };
}

export interface SingleChoiceSetting extends BaseSetting {
  key: 'shardingMode';
  format: 'singleChoice';
  index: number;
  options: (InputBoxSetting | DefaultSetting)[];
}

export interface CheckboxSetting extends BaseSetting {
  key: BooleanKeys;
  format: 'checkbox';
  state: {
    value: boolean;
    disabled: boolean;
  };
  description?: string;
}

export interface MultiCheckboxOption {
  value: string;
  label: string;
}

export interface MultiCheckboxSetting extends BaseSetting {
  key: StringKeys;
  format: 'multiCheckbox';
  options: MultiCheckboxOption[];
  state: {
    value: string[];
    disabled: boolean;
  };
  description?: string;
}

export type CustomSetting =
  | InputBoxSetting
  | DefaultSetting
  | SingleChoiceSetting
  | CheckboxSetting
  | MultiCheckboxSetting;

type InputBoxConfig = Omit<InputBoxSetting, 'format'>;

export const createInputBox = (config: InputBoxConfig): InputBoxSetting => ({
  ...config,
  format: 'inputBox',
});

type CheckboxConfig = Omit<CheckboxSetting, 'format'>;

export const createCheckbox = (config: CheckboxConfig): CheckboxSetting => ({
  ...config,
  format: 'checkbox',
});

export const getDefaultUseSignedImage = () =>
  createCheckbox({
    key: 'useSignedImage',
    label: 'Use signed image',
    state: {
      value: false,
      disabled: false,
    },
    description: 'Use signed image during provisioning',
  });

export const getDefaultUseTestRamdisk = () =>
  createCheckbox({
    key: 'useTestRamdisk',
    label: 'Use test ramdisk',
    state: {
      value: false,
      disabled: false,
    },
    description: 'Use test ramdisk during provisioning',
  });

export const getDefaultUseSatlabCache = () =>
  createCheckbox({
    key: 'useSatlabCache',
    label: 'Use satlab cache',
    state: {
      value: false,
      disabled: false,
    },
    description: 'Use satlab cache for AB and Google Drive downloads',
  });

export const getDefaultPrefetch = () =>
  createCheckbox({
    key: 'prefetch',
    label: 'Prefetch artifacts',
    state: {
      value: true,
      disabled: false,
    },
    description:
      'Download OS image and xTS suite into Satlab cache before scheduling the run (enables Use satlab cache)',
  });

export const getDefaultPrimaryAbiOnly = () =>
  createCheckbox({
    key: 'primaryAbiOnly',
    label: 'Primary ABI only',
    state: {
      value: true,
      disabled: false,
    },
    description: 'Uncheck to allow running tests on non-primary ABI',
  });

export const getDefaultCTPTimeout = () =>
  createInputBox({
    key: 'ctpTimeout',
    label: 'Overall Timeout (hrs)',
    state: {
      value: 16,
      disabled: false,
    },
    validator: positiveIntegerValidator,
  });

export const getDefaultTrTimeout = () =>
  createInputBox({
    key: 'trTimeout',
    label: 'Single shard (test runner) timeout (hrs)',
    state: {
      value: 16,
      disabled: false,
    },
    validator: positiveIntegerValidator,
  });

export const getDefaultMaxRetries = () =>
  createInputBox({
    key: 'maxRetries',
    label: 'Max retries',
    min: 0,
    max: MAX_RETRIES_LIMIT,
    step: 1,
    state: {
      value: 0,
      disabled: false,
    },
    description: MAX_RETRIES_DESCRIPTION,
    validator: integerRangeValidator(0, MAX_RETRIES_LIMIT),
  });

export const getDefaultRetryFailureType = (): MultiCheckboxSetting => ({
  key: 'retryFailureType',
  label: 'Retry failure type',
  format: 'multiCheckbox',
  options: RETRY_FAILURE_TYPE_OPTIONS,
  state: {
    value: [],
    disabled: true,
  },
  description: RETRY_FAILURE_TYPE_DESCRIPTION,
});

export const getDefaultMaxInShards = () =>
  createInputBox({
    key: 'maxInShard',
    label: 'Dynamic',
    state: {
      value: null,
      disabled: false,
    },
    validator: minMaxValidator(0, 65536),
    description: 'Maximum number of test modules in one shard',
  });

export const getDefaultNShards = () =>
  createInputBox({
    key: 'nShards',
    label: 'Static',
    state: {
      value: null,
      disabled: false,
    },
    description: 'Number of shards',
    validator: positiveIntegerValidator,
  });

export const getDefaultNone = (): DefaultSetting => ({
  key: 'default',
  label: 'Default',
  format: 'none',
  state: {
    value: null,
    disabled: false,
  },
});

export const getTestplanDefault = (): DefaultSetting => ({
  key: 'default',
  label: 'Default',
  format: 'none',
  state: {
    value: 10000,
    disabled: false,
  },
});

export const getShardingGroup = (): SingleChoiceSetting => ({
  key: 'shardingMode',
  format: 'singleChoice',
  label: 'Sharding',
  index: 0,
  options: [getDefaultNone(), getDefaultMaxInShards(), getDefaultNShards()],
});

export const getTestplanMaxInShards = () =>
  createInputBox({
    key: 'maxInShard',
    label: 'Dynamic',
    state: {
      value: 10000,
      disabled: true,
    },
    description: 'Maximum number of test modules in one shard',
  });

export const getTestplanShardingGroup = (): SingleChoiceSetting => ({
  key: 'shardingMode',
  format: 'singleChoice',
  label: 'Sharding',
  index: 0,
  options: [
    getTestplanDefault(),
    getTestplanMaxInShards(),
    getDefaultNShards(),
  ],
});

export const minMaxValidator = (min: number, max: number) => {
  return (value: number): string => {
    if (value < min || value > max) {
      return `Value must be between ${min} and ${max}.`;
    }
    return '';
  };
};

export const integerRangeValidator = (min: number, max: number) => {
  return (value: number | null): string => {
    if (value === null) {
      return '';
    }
    if (!Number.isInteger(value) || value < min || value > max) {
      return `Value must be an integer between ${min} and ${max}.`;
    }
    return '';
  };
};

export const positiveIntegerValidator = (value: number | null): string => {
  if (value !== null && value < 1) {
    return 'Value must be a positive integer.';
  }
  return '';
};

export interface ALBuildBasic {
  branch: string;
  target: string;
  build: string;
}

export interface DefaultALProvisionFields {
  mode: 'DEFAULT';
  value: ALBuildBasic;
}

export interface SkipALProvisionFields {
  mode: 'SKIP';
}

export type ALProvisionOptions =
  | DefaultALProvisionFields
  | SkipALProvisionFields;

export type AndroidBuildBasicFields = {
  mode: 'ANDROID_BUILD';
  buildValues: ALBuildBasic;
};

export type GoogleDriveBasicFields = {
  mode: 'GOOGLE_DRIVE';
  zipFileId: string;
};

export type ALTestingOptions = AndroidBuildBasicFields | GoogleDriveBasicFields;

export type ALTestingBasicFields =
  | AndroidBuildBasicFields
  | GoogleDriveBasicFields;

export type ALTestingOptionsSuiteTest = {
  suite?: string;
  testModules?: string[];
};

export type ALTestingOptionsTestplan = {
  planName: string;
};

export type TestSelection =
  | ALTestingOptionsSuiteTest
  | ALTestingOptionsTestplan
  | null;

export type GoogleDriveFile = {
  id: string;
  name: string;
};

export const MEMORY_TESTPLAN_NAME = 'avs/component/memory' as const;
export const STORAGE_TESTPLAN_NAME = 'avs/component/storage' as const;

export type MemoryTest = Testplan & {name: typeof MEMORY_TESTPLAN_NAME};
export type StorageTest =
  | (Testplan & {name: typeof STORAGE_TESTPLAN_NAME})
  | Test;
export type AVLTestplan = MemoryTest | StorageTest;
