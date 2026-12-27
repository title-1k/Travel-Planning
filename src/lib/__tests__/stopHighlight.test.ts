import { describe, expect, it } from 'vitest';
import {
  applyHighlightToPlaceName,
  detectStopHighlight,
  normalizeHotelKey,
  stripStayPrefix,
} from '../stopHighlight';

describe('stopHighlight', () => {
  it('detects Thai and English highlight keywords', () => {
    expect(detectStopHighlight('Start Trip · Home')?.type).toBe('start_trip');
    expect(detectStopHighlight('End Trip · บ้าน')?.type).toBe('arrive_home');
    expect(detectStopHighlight('เช็คอิน · Shinjuku Hotel')?.type).toBe('checkin');
    expect(detectStopHighlight('Check-out · Shinjuku Hotel')?.type).toBe('checkout');
    expect(detectStopHighlight('Senso-ji Temple')).toBeNull();
  });

  it('toggles highlight prefixes on place names', () => {
    expect(applyHighlightToPlaceName('Shinjuku Hotel', 'checkin')).toBe(
      'Check-in · Shinjuku Hotel'
    );
    expect(applyHighlightToPlaceName('Check-in · Shinjuku Hotel', 'checkin')).toBe(
      'Shinjuku Hotel'
    );
    expect(applyHighlightToPlaceName('', 'start_trip')).toBe('Start Trip');
  });

  it('strips stay prefixes and normalizes hotel keys consistently', () => {
    expect(stripStayPrefix('Check-in · Grand  Tokyo')).toBe('Grand  Tokyo');
    expect(stripStayPrefix('เช็คเอาท์ - Grand Tokyo')).toBe('Grand Tokyo');
    expect(normalizeHotelKey('Check-in · Grand   Tokyo')).toBe('grand tokyo');
    expect(normalizeHotelKey('เช็คเอาท์: grand tokyo')).toBe('grand tokyo');
  });
});
