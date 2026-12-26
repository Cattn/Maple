import type { WrappedData } from '#lib/wrapped.ts';

export const FINISH_EVENT = 'wrapped:finish-animations';

export type SlideProps = {
	data: WrappedData;
	name: string;
	onReplay: () => void;
	onClose: () => void;
	capture: () => Promise<Blob | null>;
	onDownload: () => Promise<void>;
	capturing: boolean;
};
