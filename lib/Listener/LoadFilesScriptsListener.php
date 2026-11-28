<?php

declare(strict_types=1);

namespace OCA\OpenPGPTools\Listener;

use OCP\EventDispatcher\Event;
use OCP\EventDispatcher\IEventListener;
use OCP\Util;
use OCA\Files\Event\LoadAdditionalScriptsEvent;

class LoadFilesScriptsListener implements IEventListener {

    public function handle(Event $event): void {
        if (!$event instanceof LoadAdditionalScriptsEvent) {
            return;
        }

        Util::addScript('openpgp_tools', 'main');
        Util::addStyle('openpgp_tools', 'main');
        Util::addStyle('openpgp_tools', 'notifications');
    }
}
