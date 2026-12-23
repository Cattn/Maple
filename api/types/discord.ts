export interface DiscordStatus {
	name: string | null;
	error?: string;
}

export interface DiscordSignIn {
	url: string;
	code: string;
}
