import {Chip, Tooltip} from "@mui/material";
import {useAtomValue} from "jotai";
import {FunctionComponent} from "react";

import {tooltipTimeDelay} from "../../config";
import {TrafficAnimationIcon} from "../../types/icons";
import {trafficAnimationBasisAtom} from "./TrafficAnimationLayer";

/**
 * Tells next to the timeline, while the traffic animation runs, that it is a simulation and not live traffic
 */
export const TrafficAnimationHint: FunctionComponent = () => {
    const basis = useAtomValue(trafficAnimationBasisAtom)
    if (!basis) return null

    return (
        <Tooltip
            title={"The moving dots are circuits simulated from the relays, weights and traffic of the selected day. TorMap does not see real connections."}
            placement={"top"}
            enterDelay={tooltipTimeDelay}
            describeChild
        >
            <Chip
                icon={TrafficAnimationIcon}
                label={"Simulated, not live"}
                size={"small"}
                variant={"outlined"}
                tabIndex={0}
                sx={{color: "#b4b4b4", backgroundColor: "rgba(38, 38, 38, 0.85)", borderColor: "rgba(180, 180, 180, 0.4)", "& .MuiChip-icon": {color: "#b4b4b4"}}}
            />
        </Tooltip>
    )
}
