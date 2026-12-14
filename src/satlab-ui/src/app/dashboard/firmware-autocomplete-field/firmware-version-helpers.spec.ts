import {
  filterFirmwareSuggestions,
  FIRMWARE_FORMAT_ERROR,
  FIRMWARE_PREFIX_ERROR,
  formatFirmwareDefaultHint,
  isFirmwareOverride,
  MAX_RENDERED_FIRMWARE_OPTIONS,
  resolveFirmwareOverride,
  selectNewestMilestone,
  validateFirmwareVersion,
} from './firmware-version-helpers';

describe('firmware-version-helpers', () => {
  describe('validateFirmwareVersion', () => {
    it('accepts empty, whitespace, null, and bare major.minor.patch versions', () => {
      expect(validateFirmwareVersion('')).toBeNull();
      expect(validateFirmwareVersion('   ')).toBeNull();
      expect(validateFirmwareVersion(null)).toBeNull();
      expect(validateFirmwareVersion('15217.500.0')).toBeNull();
      expect(validateFirmwareVersion('  15217.500.12  ')).toBeNull();
    });

    it('returns the prefix error when Google_<Board>. is pasted', () => {
      expect(validateFirmwareVersion('Google_Brya.15217.500.0')).toBe(
        FIRMWARE_PREFIX_ERROR
      );
      expect(validateFirmwareVersion('google_vell.15217.500.0')).toBe(
        FIRMWARE_PREFIX_ERROR
      );
    });

    it('returns the format error for malformed non-empty strings', () => {
      for (const bad of [
        '1.2',
        '1.2.3.4',
        '1.2.x',
        '1 .2.3',
        '-1.2.3',
        '1.2.3;rm',
        'R135-15217.500.0',
        '12345678901.1.0',
      ]) {
        expect(validateFirmwareVersion(bad))
          .withContext(bad)
          .toBe(FIRMWARE_FORMAT_ERROR);
      }
    });
  });

  describe('isFirmwareOverride and resolveFirmwareOverride', () => {
    it('detects overrides relative to the checklist firmware (including unset checklist)', () => {
      expect(isFirmwareOverride('', '15217.400.0')).toBeFalse();
      expect(isFirmwareOverride('   ', '')).toBeFalse();
      expect(isFirmwareOverride(' 15217.400.0 ', '15217.400.0')).toBeFalse();
      expect(isFirmwareOverride('15217.500.0', '15217.400.0')).toBeTrue();
      expect(isFirmwareOverride('15217.500.0', '')).toBeTrue();
    });

    it('resolves effective LaunchPreset override only for valid differing values (D1)', () => {
      expect(resolveFirmwareOverride('', '15217.400.0')).toBe('');
      expect(resolveFirmwareOverride(' 15217.400.0 ', '15217.400.0')).toBe('');
      expect(resolveFirmwareOverride(' 15217.500.0 ', '15217.400.0')).toBe(
        '15217.500.0'
      );
      expect(resolveFirmwareOverride('15217.500.0', '')).toBe('15217.500.0');
      expect(resolveFirmwareOverride('bad', '15217.400.0')).toBe('');
      expect(resolveFirmwareOverride('Google_Brya.15217.500.0', '')).toBe('');
    });
  });

  describe('formatFirmwareDefaultHint', () => {
    it('explains blank fallback to checklist firmware when checklist sets one (D3)', () => {
      expect(formatFirmwareDefaultHint('', ' 15217.400.0 ')).toBe(
        'Blank uses the checklist firmware 15217.400.0.'
      );
    });

    it('explains untouched prefill when checklist firmware is present', () => {
      expect(formatFirmwareDefaultHint('15217.400.0', '15217.400.0')).toBe(
        'Checklist firmware 15217.400.0. Edit to use a different version.'
      );
    });

    it('explains optional stable fallback when checklist has no firmware (D3)', () => {
      expect(formatFirmwareDefaultHint('', '')).toBe(
        'Optional. Leave blank to use Satlab stable firmware.'
      );
    });
  });

  describe('filterFirmwareSuggestions', () => {
    const many = Array.from({length: 70}, (_, i) => `15217.${500 - i}.0`);

    it('caps unfiltered results to MAX_RENDERED_FIRMWARE_OPTIONS', () => {
      expect(
        filterFirmwareSuggestions({
          versions: many,
          inputValue: '',
          checklistFirmware: '15217.400.0',
        }).length
      ).toBe(MAX_RENDERED_FIRMWARE_OPTIONS);
      expect(
        filterFirmwareSuggestions({
          versions: many,
          inputValue: '15217.400.0',
          checklistFirmware: '15217.400.0',
        }).length
      ).toBe(MAX_RENDERED_FIRMWARE_OPTIONS);
    });

    it('filters by substring, honors showAll and custom limit, and handles non-positive limit', () => {
      expect(
        filterFirmwareSuggestions({
          versions: many,
          inputValue: '499',
          checklistFirmware: '15217.400.0',
        })
      ).toEqual(['15217.499.0']);
      expect(
        filterFirmwareSuggestions({
          versions: many,
          inputValue: 'no-match',
          checklistFirmware: '15217.400.0',
        })
      ).toEqual([]);
      expect(
        filterFirmwareSuggestions({
          versions: many,
          inputValue: 'no-match',
          checklistFirmware: '15217.400.0',
          showAll: true,
          limit: 5,
        }).length
      ).toBe(5);
      expect(
        filterFirmwareSuggestions({
          versions: many,
          inputValue: '',
          checklistFirmware: '',
          limit: 0,
        })
      ).toEqual([]);
    });
  });

  describe('selectNewestMilestone', () => {
    it('returns the highest numeric milestone or empty string for empty input', () => {
      expect(selectNewestMilestone([])).toBe('');
      expect(selectNewestMilestone(['135', '134', '133'])).toBe('135');
      expect(selectNewestMilestone(['130', '136', '134'])).toBe('136');
    });
  });
});
