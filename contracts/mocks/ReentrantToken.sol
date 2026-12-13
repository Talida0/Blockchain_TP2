// SPDX-License-Identifier: MIT
pragma solidity ^0.8.39;

import "@openzeppelin/contracts/token/ERC20/ERC20.sol";
import "../GeneralAssembly.sol";

/**
 * @title ReentrantToken
 * @notice Jeton malveillant utilisé uniquement par les tests, jamais déployé.
 * @dev Pendant la restitution, il rappelle `closeResolution` pour tenter une
 * réentrance, puis mémorise le résultat de sa tentative.
 */
contract ReentrantToken is ERC20 {
    GeneralAssembly private target;
    uint256 private targetResolution;

    uint256 public attempts;
    bool public attackSucceeded;
    bytes4 public lastError;

    constructor() ERC20("Jeton malveillant", "EVIL") {}

    function arm(GeneralAssembly target_, uint256 targetResolution_) external {
        target = target_;
        targetResolution = targetResolution_;
    }

    function mint(address account, uint256 amount) external {
        _mint(account, amount);
    }

    function transfer(address to, uint256 amount) public override returns (bool) {
        if (address(target) != address(0) && attempts == 0) {
            attempts++;
            (bool success, bytes memory data) = address(target).call(
                abi.encodeCall(GeneralAssembly.closeResolution, (0, targetResolution))
            );
            attackSucceeded = success;
            if (!success) lastError = bytes4(data);
        }
        return super.transfer(to, amount);
    }
}
