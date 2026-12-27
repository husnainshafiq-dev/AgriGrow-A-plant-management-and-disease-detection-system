import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import Home from '../Home';
import { uiTranslations } from '../../i18n/uiTranslations';

const detector = vi.hoisted(() => ({
    marked: false,
    load: vi.fn(),
    loaded: vi.fn(),
}));

vi.mock('../../offlineModelMeta', () => ({
    isOfflineModelMarkedInstalled: () => detector.marked,
}));
vi.mock('../../offlineModel', () => ({
    loadOfflineModel: detector.load,
    isModelLoaded: detector.loaded,
}));
vi.mock('../../context/LanguageContext', () => ({
    useLanguage: () => ({ t: (key) => key.split('.').reduce((value, part) => value?.[part], uiTranslations.en) ?? key }),
}));
vi.mock('../../offlineStorage', () => ({
    saveOfflineScan: vi.fn(),
    syncToServer: vi.fn(),
}));
vi.mock('../../components/BookmarkButton', () => ({ default: () => null }));

const page = (isOnline) => (
    <MemoryRouter>
        <Home isOnline={isOnline} modelReady={false} loadingStatus="" />
    </MemoryRouter>
);

describe('offline detector availability', () => {
    beforeEach(() => {
        detector.marked = false;
        detector.load.mockReset();
        detector.loaded.mockReset();
        localStorage.clear();
    });

    it('keeps the detector layout visible but locks every upload path without a saved model', async () => {
        const view = render(page(true));
        expect(screen.getByRole('button', { name: 'Save for offline' })).toBeInTheDocument();
        expect(screen.getByText('Plant Disease Detector')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Upload a leaf image' })).toBeInTheDocument();

        view.rerender(page(false));
        expect(await screen.findByText('Offline detector unavailable')).toBeInTheDocument();
        expect(screen.getByRole('status', { name: 'Locked plant disease detector' })).toBeInTheDocument();
        expect(screen.getByText('Plant Disease Detector')).toBeInTheDocument();
        expect(screen.getByText('Drag & drop a leaf image here')).toBeInTheDocument();
        expect(screen.getByText(/Turn on mobile data or Wi-Fi for online detection/i)).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'Save for offline' })).not.toBeInTheDocument();
        const dropzone = screen.getByRole('button', { name: 'Upload a leaf image' });
        const input = document.querySelector('input[type="file"]');
        expect(dropzone).toHaveAttribute('aria-disabled', 'true');
        expect(dropzone).toHaveAttribute('tabindex', '-1');
        expect(input).toBeDisabled();
        expect(screen.getByRole('button', { name: /Select Image to Analyse/i })).toBeDisabled();
        const openPicker = vi.spyOn(input, 'click');
        fireEvent.click(dropzone);
        fireEvent.drop(dropzone, { dataTransfer: { files: [new File(['leaf'], 'leaf.png', { type: 'image/png' })] } });
        expect(openPicker).not.toHaveBeenCalled();
        expect(screen.queryByAltText('Leaf preview')).not.toBeInTheDocument();
    });

    it('does not trust an installed marker when the saved model cannot load', async () => {
        detector.marked = true;
        detector.load.mockResolvedValue(null);
        detector.loaded.mockReturnValue(false);
        localStorage.setItem('agrigrow_model_version', '4.0.0');

        render(page(false));
        await waitFor(() => expect(screen.getByText('Offline detector unavailable')).toBeInTheDocument());
        expect(screen.getByRole('button', { name: 'Upload a leaf image' })).toHaveAttribute('aria-disabled', 'true');
        expect(localStorage.getItem('agrigrow_model_version')).toBeNull();
        expect(detector.load).toHaveBeenCalledWith(undefined, { offlineOnly: true });
    });

    it('enables upload only after the saved model loads offline', async () => {
        detector.marked = true;
        detector.load.mockResolvedValue({});
        detector.loaded.mockReturnValue(true);

        render(page(false));
        expect(screen.getByRole('button', { name: 'Upload a leaf image' })).toHaveAttribute('aria-disabled', 'true');
        expect(await screen.findByText('Offline detector ready')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'Upload a leaf image' })).toHaveAttribute('aria-disabled', 'false');
        expect(screen.queryByRole('status', { name: 'Locked plant disease detector' })).not.toBeInTheDocument();
    });
});
