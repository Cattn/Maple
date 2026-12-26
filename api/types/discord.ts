export interface DiscordAccount {
	id: string;
	name: string;
}

export interface DiscordStatus {
	accounts: DiscordAccount[];
	error?: string;
}

export interface DiscordSignIn {
	url: string;
	code: string;
}
