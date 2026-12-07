import { render, screen } from '@testing-library/react';
import { FakeTrack, fakeStream } from '@teleconsulta/media/testing';
import { CameraPreview } from './CameraPreview';

function videoElement(container: HTMLElement): HTMLVideoElement {
  const video = container.querySelector('video');
  if (!video) throw new Error('no <video>');
  return video;
}

describe('CameraPreview', () => {
  it('shows the stream in a muted, mirrored video', () => {
    const stream = fakeStream(new FakeTrack('video'));
    const { container } = render(
      <CameraPreview stream={stream} placeholder={null} />,
    );

    const video = videoElement(container);
    expect(video.srcObject).toBe(stream);
    expect(video.muted).toBe(true);
    expect(video.hidden).toBe(false);
    expect(video.className).toContain('-scale-x-100');
    expect(video.getAttribute('aria-label')).toBe('Prévia da sua câmera');
  });

  it('says the camera is off, keeping the video element hidden', () => {
    const { container } = render(
      <CameraPreview
        stream={fakeStream(new FakeTrack('audio'))}
        placeholder="Câmera desligada"
      />,
    );

    expect(screen.getByText('Câmera desligada')).toBeTruthy();
    expect(videoElement(container).hidden).toBe(true);
    expect(videoElement(container).srcObject).toBeNull();
  });

  it('shows no overlay text while the camera is starting', () => {
    render(<CameraPreview stream={null} placeholder={null} />);

    expect(screen.queryByText('Câmera desligada')).toBeNull();
  });

  it('keeps the same <video> element through on → recovering → on', () => {
    const first = fakeStream(new FakeTrack('video'));
    const { container, rerender } = render(
      <CameraPreview stream={first} placeholder={null} />,
    );
    const element = videoElement(container);

    // Recovering: the track ended and a new one is being requested.
    rerender(<CameraPreview stream={null} placeholder={null} />);
    expect(videoElement(container)).toBe(element);
    expect(element.srcObject).toBeNull();
    expect(element.hidden).toBe(true);

    const recovered = fakeStream(new FakeTrack('video'));
    rerender(<CameraPreview stream={recovered} placeholder={null} />);
    expect(videoElement(container)).toBe(element);
    expect(element.srcObject).toBe(recovered);
    expect(element.hidden).toBe(false);
  });

  it('keeps the same <video> element through on → off → on', () => {
    const stream = fakeStream(new FakeTrack('video'));
    const { container, rerender } = render(
      <CameraPreview stream={stream} placeholder={null} />,
    );
    const element = videoElement(container);

    rerender(<CameraPreview stream={null} placeholder="Câmera desligada" />);
    expect(videoElement(container)).toBe(element);
    expect(screen.getByText('Câmera desligada')).toBeTruthy();

    rerender(<CameraPreview stream={stream} placeholder={null} />);
    expect(videoElement(container)).toBe(element);
    expect(element.srcObject).toBe(stream);
  });
});
