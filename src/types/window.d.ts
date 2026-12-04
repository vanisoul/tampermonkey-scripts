import $ from 'jquery';

declare global {
    interface Window extends Record<string, unknown> {
        $: typeof $;
        jQuery: typeof $;
    }
}