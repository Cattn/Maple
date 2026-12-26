import * as z from 'zod';

const seconds = z.number().min(0).max(86400);
const deviceId = z.string().min(1).max(128);
const artwork = z
	.string()
	.max(96_000)
	.regex(/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/);
const loop = z.enum(['off', 'all', 'one']);
const kind = z.enum(['playlist', 'album', 'library']);

const track = z.object({
	id: z.string().min(1).max(128),
	title: z.string().max(512),
	artist: z.string().max(512),
	album: z.string().max(512),
	duration: seconds,
	artwork: artwork.optional()
});

export const connectStateSchema = z
	.object({
		track: track.nullable(),
		playing: z.boolean(),
		position: seconds,
		duration: seconds,
		shuffle: z.boolean(),
		loop,
		volume: z.number().min(0).max(100),
		source: z.object({
			type: z.string().max(32),
			id: z.string().max(128).optional(),
			label: z.string().max(512).optional(),
			edited: z.boolean().optional()
		}),
		queue: z.array(track.omit({ artwork: true })).max(50)
	})
	.nullable();

const continueSnapshot = z.object({
	before: z.array(track.omit({ artwork: true })).max(300).optional(),
	current: track.omit({ artwork: true }),
	queue: z.array(track.omit({ artwork: true })).max(300),
	position: seconds,
	playing: z.boolean(),
	shuffle: z.boolean(),
	loop,
	source: z.object({
		type: z.string().max(32),
		id: z.string().max(128).optional(),
		label: z.string().max(512).optional(),
		edited: z.boolean().optional()
	})
});

export const commandTypes = [
	'toggle',
	'play',
	'pause',
	'next',
	'previous',
	'seek',
	'volume',
	'shuffle',
	'loop',
	'playIndex',
	'playCollection',
	'continue',
	'enqueue',
	'expectFrom',
	'sendTracks'
] as const;

export const connectCommandSchema = z.discriminatedUnion('type', [
	z.object({ type: z.literal('toggle') }),
	z.object({ type: z.literal('play') }),
	z.object({ type: z.literal('pause') }),
	z.object({ type: z.literal('next') }),
	z.object({ type: z.literal('previous') }),
	z.object({ type: z.literal('seek'), position: seconds }),
	z.object({ type: z.literal('volume'), volume: z.number().min(0).max(100) }),
	z.object({ type: z.literal('shuffle'), enabled: z.boolean() }),
	z.object({ type: z.literal('loop'), mode: loop }),
	z.object({ type: z.literal('playIndex'), index: z.number().int().min(0).max(100_000) }),
	z.object({
		type: z.literal('playCollection'),
		kind,
		id: z.string().min(1).max(128).optional(),
		trackId: z.string().min(1).max(128).optional()
	}),
	z.object({
		type: z.literal('continue'),
		replace: z.boolean().optional(),
		exact: z.boolean().optional(),
		snapshot: continueSnapshot
	}),
	z.object({
		type: z.literal('enqueue'),
		tracks: z.array(track.omit({ artwork: true })).min(1).max(300),
		next: z.boolean().optional()
	}),
	z.object({ type: z.literal('expectFrom'), deviceId, context: continueSnapshot.optional() }),
	z.object({
		type: z.literal('sendTracks'),
		trackIds: z.array(z.string().min(1).max(128)).min(1).max(500),
		targetDeviceId: deviceId,
		collection: z.object({ kind: z.enum(['album', 'playlist']), id: z.string().min(1).max(128) }).optional()
	})
]);

export const continueResultSchema = z.object({
	matched: z.boolean(),
	missing: z.number().int().min(0).max(1000),
	rebuilt: z.boolean().optional()
});

const page = { offset: z.number().int().min(0).max(1_000_000), limit: z.number().int().min(1).max(200) };

export const connectQuerySchema = z.discriminatedUnion('type', [
	z.object({ type: z.literal('library') }),
	z.object({ type: z.literal('albums'), ...page }),
	z.object({
		type: z.literal('collection'),
		kind,
		id: z.string().min(1).max(128).optional(),
		...page
	}),
	z.object({
		type: z.literal('artwork'),
		items: z
			.array(z.object({ kind: z.enum(['playlist', 'album', 'track']), id: z.string().min(1).max(128) }))
			.min(1)
			.max(32)
	}),
	z.object({ type: z.literal('match'), tracks: z.array(track.omit({ artwork: true })).min(1).max(500) }),
	z.object({ type: z.literal('context') })
]);

export const connectCommandRequestSchema = z.object({
	targetDeviceId: deviceId,
	command: connectCommandSchema
});

export const connectQueryRequestSchema = z.object({
	targetDeviceId: deviceId,
	query: connectQuerySchema
});
