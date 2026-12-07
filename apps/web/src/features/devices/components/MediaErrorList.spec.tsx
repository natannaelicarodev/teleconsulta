import { render, screen } from '@testing-library/react';
import { MediaErrorList } from './MediaErrorList';

describe('MediaErrorList', () => {
  it('keeps an empty alert region when there is no error', () => {
    render(<MediaErrorList errors={[]} onRetry={vi.fn()} />);

    expect(screen.getByRole('alert').textContent).toBe('');
  });

  it('renders each error inside the same alert region', () => {
    const { rerender } = render(
      <MediaErrorList errors={[]} onRetry={vi.fn()} />,
    );
    const region = screen.getByRole('alert');

    rerender(
      <MediaErrorList
        errors={[{ kind: 'device-in-use', target: 'camera' }]}
        onRetry={vi.fn()}
      />,
    );

    expect(screen.getByRole('alert')).toBe(region);
    expect(region.textContent).toContain('A câmera está em uso');
    expect(screen.getAllByRole('alert')).toHaveLength(1);
  });
});
