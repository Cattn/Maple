import * as z from 'zod';
import { commandTypes } from './connect.js';
// checks if the sent data meets our requirements

export const MAX_BATCH_FILES = 500;

const byteCount = z.number().int().positive().max(Number.MAX_SAFE_INTEGER);

const transferFileSchema = z.object({
	name: z.string().trim().min(1).max(255),
	size: byteCount,
	type: z.string().max(255)
});

const batchTrackSchema = z.object({
	title: z.string().max(200),
	artist: z.string().max(200),
	file: transferFileSchema
});

const transferBatchSchema = z.object({
	id: z.uuid(),
	index: z.number().int().nonnegative(),
	count: z.number().int().min(1).max(MAX_BATCH_FILES),
	remainingBytes: byteCount,
	tracks: z.array(batchTrackSchema).max(MAX_BATCH_FILES).optional(),
	album: z.string().trim().min(1).max(255).optional(),
	albumArtist: z.string().trim().max(255).optional(),
	playlist: z.string().trim().min(1).max(255).optional()
})

export const manifestRequestSchema = z.object({
	targetDeviceId: z.string().min(1).max(128)
});

export const manifestSchema = z
	.array(
		z.object({
			id: z.string().min(1).max(128),
			title: z.string(),
			artist: z.string()
		})
	)

export const trackRequestSchema = z.object({
	trackIds: z.array(z.string().min(1).max(128)).min(1).max(MAX_BATCH_FILES)
});

export const transferRequestSchema = z.object({
	targetDeviceId: z.string().min(1).max(128).optional(),
	friendId: z.string().min(1).max(128).optional(),
	file: transferFileSchema,
	batch: transferBatchSchema.optional()
});

export const deviceRegistrationSchema = z.object({
	id: z.uuid(),
	name: z.string().trim().min(1).max(40),
	deviceType: z.enum(['desktop', 'mobile', 'app']).default('app'),
	trackCount: z.number().int().nonnegative().optional(),
	capabilities: z
		.object({
			receive: z.boolean().default(false),
			control: z.boolean(),
			commands: z.array(z.enum(commandTypes)).max(commandTypes.length).optional(),
			library: z.boolean().optional()
		})
		.optional(),
	protocol: z.number().int().positive().optional()
});

export const transferDecisionSchema = z.object({
	transferId: z.uuid(),
	accepted: z.boolean()
});

export const transferCancelSchema = z.object({
	transferId: z.uuid()
});

export const transferReadySchema = z.object({
	transferId: z.uuid(),
	peerId: z
		.string()
		.max(128)
		.regex(/^[a-zA-Z0-9]+(?:[ _-][a-zA-Z0-9]+)*$/)
});

export const transferFinishSchema = z.object({
	transferId: z.uuid(),
	outcome: z.enum(['completed', 'failed'])
});
