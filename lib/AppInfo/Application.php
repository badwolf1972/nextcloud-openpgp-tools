<?php

declare(strict_types=1);

namespace OCA\OpenPGPTools\AppInfo;

use OCP\AppFramework\App;
use OCP\AppFramework\Bootstrap\IBootstrap;
use OCP\AppFramework\Bootstrap\IRegistrationContext;
use OCP\AppFramework\Bootstrap\IBootContext;
use OCA\Files\Event\LoadAdditionalScriptsEvent;
use OCA\OpenPGPTools\Listener\LoadFilesScriptsListener;

class Application extends App implements IBootstrap {
    public const APP_ID = 'openpgp_tools';

    public function __construct(array $urlParams = []) {
        parent::__construct(self::APP_ID, $urlParams);
    }

    public function register(IRegistrationContext $context): void {
        $context->registerEventListener(
            LoadAdditionalScriptsEvent::class,
            LoadFilesScriptsListener::class
        );
    }

    public function boot(IBootContext $context): void {
    }
}
