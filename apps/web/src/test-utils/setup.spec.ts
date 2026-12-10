import { getConfig } from '@testing-library/react';

describe('test setup', () => {
  it('gives findBy* and waitFor 3 s before they fail', () => {
    expect(getConfig().asyncUtilTimeout).toBe(3_000);
  });
});
